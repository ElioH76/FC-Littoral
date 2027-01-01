import "server-only";

import { z } from "zod";

import { audit, db, type Queryable, type Row } from "@/lib/store/db";
import { StoreError } from "@/lib/store/errors";
import { printLabel } from "@/lib/store/format";
import { printFields } from "@/lib/store/orders";
import { ensureStageSchema } from "@/lib/store/stages";
import { STORE_MODE } from "@/lib/store/stripe";
import { MAX_LINE_QTY, ONE_SIZE, type ExtraShirt } from "@/lib/store/types";

/**
 * Maillots « hors boutique » : ajoutés à la main par l'admin pour partir dans la commande
 * fournisseur. Ce ne sont PAS des ventes : ni paiement, ni chiffre d'affaires, ni
 * commission du club, ni minimum de 20, ni stock.
 */
export const extraSchema = z.object({
  productId: z.uuid(),
  size: z.string().max(60),
  ...printFields,
  quantity: z.number().int().min(1, "Quantité : 1 au minimum.").max(MAX_LINE_QTY, `Quantité : ${MAX_LINE_QTY} au maximum.`),
  note: z.string().trim().max(60, "Pour qui : 60 caractères maximum."),
});

/** La table n'existe pas tant que rien n'a été ajouté sur une base plus ancienne. */
export async function hasExtras(q: Queryable): Promise<boolean> {
  const [row] = await q.query("SELECT to_regclass('extra_shirts') IS NOT NULL AS ok");
  return row.ok;
}

export async function listExtras(q: Queryable): Promise<ExtraShirt[]> {
  if (!(await hasExtras(q))) return [];
  const rows = await q.query(
    `SELECT e.*, p.name FROM extra_shirts e JOIN products p ON p.id = e.product_id
     WHERE e.mode = $1 ORDER BY e.created_at, e.id`,
    [STORE_MODE],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    size: r.size,
    printName: r.print_name,
    printNumber: r.print_number,
    quantity: r.quantity,
    note: r.note,
  }));
}

const summary = (name: string, r: Row) =>
  [`${r.quantity} × ${name}`, r.size, printLabel({ printName: r.print_name, printNumber: r.print_number }), r.note]
    .filter(Boolean)
    .join(", ");

export async function addExtra(input: z.infer<typeof extraSchema>): Promise<void> {
  await ensureStageSchema();
  await (await db()).tx(async (tx) => {
    const [product] = await tx.query(
      "SELECT id, name, personalization FROM products WHERE id = $1 AND archived_at IS NULL",
      [input.productId],
    );
    if (!product) throw new StoreError("not_found", "Modèle introuvable.", 404);
    const sizes = await tx.query("SELECT label FROM product_sizes WHERE product_id = $1", [product.id]);
    const allowed = sizes.length ? sizes.map((s) => s.label) : [ONE_SIZE];
    if (!allowed.includes(input.size)) throw new StoreError("invalid", "Choisis une taille de ce modèle.");
    if ((input.printName || input.printNumber) && !product.personalization) {
      throw new StoreError("invalid", "Ce modèle ne peut pas être floqué.");
    }
    const [row] = await tx.query(
      `INSERT INTO extra_shirts (mode, product_id, size, print_name, print_number, quantity, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [STORE_MODE, product.id, input.size, input.printName, input.printNumber, input.quantity, input.note],
    );
    await audit(tx, "admin", "horsboutique.ajoute", { resume: summary(product.name, row) });
  });
}

export async function removeExtra(id: string): Promise<void> {
  await ensureStageSchema();
  await (await db()).tx(async (tx) => {
    const [row] = await tx.query(
      `DELETE FROM extra_shirts e USING products p
       WHERE e.id = $1 AND e.mode = $2 AND p.id = e.product_id RETURNING e.*, p.name`,
      [id, STORE_MODE],
    );
    if (!row) throw new StoreError("not_found", "Maillot introuvable.", 404);
    await audit(tx, "admin", "horsboutique.retire", { resume: summary(row.name, row) });
  });
}
