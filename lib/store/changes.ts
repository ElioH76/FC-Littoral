import "server-only";

import { z } from "zod";

import { RESERVED_SQL, readSettings, refreshStorefront } from "@/lib/store/catalog";
import { audit, db, type Queryable, type Row } from "@/lib/store/db";
import { deliverEmails, queueChangeEmail } from "@/lib/store/emails";
import { StoreError } from "@/lib/store/errors";
import { printLabel } from "@/lib/store/format";
import { addressSchema, contactSchema, getOrder, printFields, recomputeOrder } from "@/lib/store/orders";

/**
 * Corrections d'une commande déjà payée, à montant constant : taille, modèle au
 * même prix, flocage, coordonnées. Retirer un article passe par un remboursement ;
 * en ajouter un passe par une nouvelle commande, car il faut un nouveau paiement.
 */

export const changeItemSchema = z.object({
  orderId: z.uuid(),
  itemId: z.uuid(),
  /** Nombre d'exemplaires à changer : le reste de la ligne ne bouge pas. */
  quantity: z.number().int().min(1),
  productId: z.uuid(),
  size: z.string().max(40),
  ...printFields,
  notify: z.boolean(),
});

export const changeContactSchema = z.object({
  orderId: z.uuid(),
  customer: contactSchema,
  address: addressSchema.nullable(),
});

async function lockEditable(tx: Queryable, orderId: string): Promise<Row> {
  const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
  if (!order) throw new StoreError("not_found", "Commande introuvable.", 404);
  if (order.payment_status !== "paid" && order.payment_status !== "partially_refunded") {
    throw new StoreError("not_editable", "Seule une commande payée et non remboursée est modifiable.");
  }
  if (order.delivery_status !== "en_attente") {
    throw new StoreError("not_editable", "Commande déjà expédiée ou remise : elle n'est plus modifiable.");
  }
  if (order.anonymized_at) {
    throw new StoreError("not_editable", "Les données de cette commande ont été effacées.");
  }
  return order;
}

export async function changeItem(input: z.infer<typeof changeItemSchema>): Promise<void> {
  const base = await db();
  await base.tx(async (tx) => {
    // Produit d'abord, commande ensuite : même ordre de verrous que la vente.
    const [product] = await tx.query(
      "SELECT * FROM products WHERE id = $1 AND archived_at IS NULL FOR UPDATE",
      [input.productId],
    );
    await lockEditable(tx, input.orderId);
    const [item] = await tx.query("SELECT * FROM order_items WHERE id = $1 AND order_id = $2", [
      input.itemId,
      input.orderId,
    ]);
    if (!item || !product) throw new StoreError("not_found", "Article introuvable.", 404);

    // Les exemplaires remboursés, ou en cours de remboursement, sont figés.
    const refunds = await tx.query(
      "SELECT items FROM refunds WHERE order_id = $1 AND status <> 'failed'",
      [input.orderId],
    );
    const refunded = refunds
      .flatMap((r) => r.items as { id: string; quantity: number }[])
      .filter((r) => r.id === item.id)
      .reduce((n, r) => n + r.quantity, 0);
    if (input.quantity > item.quantity - refunded) {
      throw new StoreError("invalid", "Quantité supérieure aux articles encore modifiables.");
    }

    const sameProduct = product.id === item.product_id;
    if (!sameProduct && product.price_cents !== item.unit_price_cents) {
      throw new StoreError(
        "price_differs",
        "Ce modèle n'est pas au même prix : remboursez l'article, puis faites passer une nouvelle commande.",
      );
    }
    const printChanged =
      input.printName !== item.print_name || input.printNumber !== item.print_number;
    if ((input.printName || input.printNumber) && !product.personalization && (printChanged || !sameProduct)) {
      throw new StoreError("invalid", `${product.name} ne peut pas être floqué.`);
    }
    const sizeChanged = !sameProduct || input.size !== item.size;
    if (!sizeChanged && !printChanged) throw new StoreError("invalid", "Rien n'a changé.");
    if (sizeChanged) await assertStock(tx, product, input.size, input.quantity, sameProduct);

    const next = {
      productId: product.id,
      // Même modèle : on garde le nom et la commission figés à la commande.
      reference: sameProduct ? item.reference : product.reference,
      name: sameProduct ? item.name : product.name,
      commission: sameProduct ? item.commission_cents : (product.commission_cents ?? 0),
    };
    const values = [
      next.productId, next.reference, next.name, input.size,
      input.printName, input.printNumber, next.commission,
    ];
    if (input.quantity === item.quantity) {
      await tx.query(
        `UPDATE order_items SET product_id=$1, reference=$2, name=$3, size=$4, print_name=$5,
           print_number=$6, commission_cents=$7 WHERE id = $8`,
        [...values, item.id],
      );
    } else {
      await tx.query("UPDATE order_items SET quantity = quantity - $2 WHERE id = $1", [
        item.id,
        input.quantity,
      ]);
      await tx.query(
        `INSERT INTO order_items (product_id, reference, name, size, print_name, print_number,
           commission_cents, order_id, quantity, unit_price_cents)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [...values, input.orderId, input.quantity, item.unit_price_cents],
      );
    }
    await recomputeOrder(tx, input.orderId);

    // Le nom floqué est une donnée personnelle : le journal dit qu'il a changé, sans le citer.
    const summary = [
      `${input.quantity} × ${item.name}`,
      !sameProduct && `remplacé par ${next.name}`,
      sizeChanged && `${item.size} → ${input.size}`,
      printChanged && (printLabel(input) ? "flocage modifié" : "flocage retiré"),
    ];
    await audit(tx, "admin", "commande.modifiee", { resume: summary.filter(Boolean).join(", ") }, input.orderId);
    if (input.notify) {
      const [order, settings] = [await getOrder(tx, input.orderId), await readSettings(tx)];
      if (order && settings) await queueChangeEmail(tx, order, settings);
    }
  });
  refreshStorefront();
  if (input.notify) await deliverEmails(input.orderId);
}

/** La nouvelle taille existe-t-elle, et en reste-t-il assez ? */
async function assertStock(tx: Queryable, product: Row, label: string, wanted: number, sameProduct: boolean) {
  const [size] = await tx.query("SELECT * FROM product_sizes WHERE product_id = $1 AND label = $2", [
    product.id,
    label,
  ]);
  if (!size) throw new StoreError("invalid", `${product.name} : la taille « ${label} » n'existe pas.`);
  const [used] = await tx.query(
    `SELECT COALESCE(SUM(i.quantity - i.refunded_quantity), 0)::int AS total,
       COALESCE(SUM(i.quantity - i.refunded_quantity) FILTER (WHERE i.size = $2), 0)::int AS size
     FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE i.product_id = $1 AND ${RESERVED_SQL}`,
    [product.id, label],
  );
  const full =
    (size.max_quantity != null && used.size + wanted > size.max_quantity) ||
    (!sameProduct && product.max_quantity != null && used.total + wanted > product.max_quantity);
  if (full) throw new StoreError("out_of_stock", `${product.name} (${label}) : quantité maximale atteinte.`, 409);
}

export async function changeContact(input: z.infer<typeof changeContactSchema>): Promise<void> {
  await (await db()).tx(async (tx) => {
    const order = await lockEditable(tx, input.orderId);
    if (order.delivery_mode === "shipping" && !input.address) {
      throw new StoreError("invalid", "Adresse de livraison obligatoire.");
    }
    const c = input.customer;
    const [customer] = await tx.query(
      `INSERT INTO customers (email, first_name, last_name, phone) VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO UPDATE SET first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name, phone = EXCLUDED.phone, updated_at = now()
       RETURNING id`,
      [c.email, c.firstName, c.lastName, c.phone],
    );
    await tx.query(
      `UPDATE orders SET customer_id=$2, first_name=$3, last_name=$4, email=$5, phone=$6, address=$7
       WHERE id = $1`,
      [
        order.id, customer.id, c.firstName, c.lastName, c.email, c.phone,
        order.delivery_mode === "shipping" ? JSON.stringify(input.address) : null,
      ],
    );
    // Ancienne adresse e-mail : effacée si plus aucune commande ne l'utilise.
    await tx.query(
      "DELETE FROM customers c WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = c.id)",
      [order.customer_id],
    );
    await audit(tx, "admin", "commande.contact", {}, order.id);
  });
}
