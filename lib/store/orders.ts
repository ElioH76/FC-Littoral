import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";

import {
  RESERVED_SQL,
  getFreshSettings,
  refreshStorefront,
} from "@/lib/store/catalog";
import { audit, db, isUniqueViolation, type Queryable, type Row } from "@/lib/store/db";
import { StoreError } from "@/lib/store/errors";
import { formatDateTime, hasPrint, printLabel, saleState } from "@/lib/store/format";
import { STORE_MODE, stripe } from "@/lib/store/stripe";
import { MAX_LINE_QTY, PRINT_NAME_MAX, type StoreOrder, type StoreSettings } from "@/lib/store/types";

/** Durée de vie d'un paiement ouvert. Minimum imposé par Stripe : 30 minutes. */
const SESSION_MINUTES = 31;
const MAX_PENDING_PER_EMAIL = 5;

/* ------------------------------ Validation ------------------------------ */

const text = (max: number, label: string) =>
  z.string().trim().min(1, `${label} : champ obligatoire.`).max(max, `${label} : trop long.`);

/** Flocage au dos. Aussi utilisé pour corriger une commande payée. */
export const printFields = {
  printName: z
    .string()
    .trim()
    .toUpperCase()
    .max(PRINT_NAME_MAX, `Flocage : ${PRINT_NAME_MAX} caractères maximum.`)
    .regex(/^[\p{L} '.\-]*$/u, "Flocage : lettres, espaces, tirets et apostrophes seulement."),
  printNumber: z.string().regex(/^\d{0,2}$/, "Numéro : 2 chiffres maximum."),
};

export const contactSchema = z.object({
  firstName: text(60, "Prénom"),
  lastName: text(60, "Nom"),
  email: z.email("Adresse e-mail invalide.").max(200).toLowerCase(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d .\-()]{9,20}$/, "Numéro de téléphone invalide.")
    .refine((v) => v.replace(/\D/g, "").length >= 9, "Numéro de téléphone invalide."),
});

export const addressSchema = z.object({
  line1: text(120, "Adresse"),
  line2: z.string().trim().max(120).default(""),
  postalCode: z.string().trim().regex(/^\d{5}$/, "Code postal invalide (5 chiffres)."),
  city: text(80, "Ville"),
});

export const checkoutSchema = z
  .object({
    idempotencyKey: z.uuid(),
    /** Total affiché au client : sert uniquement à détecter un prix qui a changé. */
    expectedTotalCents: z.number().int(),
    /** Commande en attente à abandonner (panier modifié depuis). */
    replaces: z.string().max(80).optional(),
    items: z
      .array(
        z.object({
          slug: z.string().max(100),
          size: z.string().max(40),
          ...printFields,
          quantity: z.number().int().min(1).max(MAX_LINE_QTY),
        }),
      )
      .min(1, "Votre panier est vide.")
      .max(30, "Trop d'articles différents dans le panier."),
    customer: contactSchema,
    deliveryMode: z.enum(["pickup", "shipping"]),
    address: addressSchema.nullable(),
    acceptTerms: z.literal(true, "Vous devez accepter les conditions générales de vente."),
  })
  .refine((v) => v.deliveryMode === "pickup" || v.address !== null, {
    message: "Adresse de livraison obligatoire.",
    path: ["address"],
  });

export type CheckoutInput = z.infer<typeof checkoutSchema>;

/* -------------------------------- Lecture -------------------------------- */

const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

function toOrder(row: Row, items: Row[]): StoreOrder {
  return {
    id: row.id,
    number: row.number,
    token: row.token,
    // Un paiement en attente dont le délai est passé est affiché comme expiré,
    // même si l'événement Stripe n'est pas encore arrivé.
    paymentStatus:
      row.payment_status === "pending" && new Date(row.expires_at).getTime() < Date.now()
        ? "expired"
        : row.payment_status,
    prepStatus: row.prep_status,
    deliveryStatus: row.delivery_status,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    deliveryMode: row.delivery_mode,
    address: row.address,
    itemsCents: row.items_cents,
    shippingCents: row.shipping_cents,
    totalCents: row.total_cents,
    refundedCents: row.refunded_cents,
    createdAt: iso(row.created_at)!,
    paidAt: iso(row.paid_at),
    expiresAt: iso(row.expires_at)!,
    items: items.map((i) => ({
      id: i.id,
      reference: i.reference,
      name: i.name,
      size: i.size,
      printName: i.print_name,
      printNumber: i.print_number,
      quantity: i.quantity,
      refundedQuantity: i.refunded_quantity,
      unitPriceCents: i.unit_price_cents,
      commissionCents: i.commission_cents,
    })),
  };
}

export async function hydrateOrders(q: Queryable, rows: Row[]): Promise<StoreOrder[]> {
  if (rows.length === 0) return [];
  const items = await q.query(
    "SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY name, size, id",
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => toOrder(r, items.filter((i) => i.order_id === r.id)));
}

export async function getOrder(q: Queryable, id: string): Promise<StoreOrder | null> {
  const rows = await q.query("SELECT * FROM orders WHERE id = $1", [id]);
  return (await hydrateOrders(q, rows))[0] ?? null;
}

/** Commande retrouvée par son jeton secret (lien client). */
export async function getOrderByToken(token: string): Promise<StoreOrder | null> {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const base = await db();
  const rows = await base.query("SELECT * FROM orders WHERE token = $1", [token]);
  return (await hydrateOrders(base, rows))[0] ?? null;
}

/** Page Stripe encore ouverte d'une commande en attente, pour reprendre le paiement. */
export async function getResumeUrl(token: string): Promise<string | null> {
  const [row] = await (await db()).query(
    `SELECT stripe_session_url FROM orders
     WHERE token = $1 AND payment_status = 'pending' AND expires_at > now()`,
    [token],
  );
  return row?.stripe_session_url ?? null;
}

/* ------------------------------- Création ------------------------------- */

/** `early` : administrateur connecté, autorisé à essayer la boutique avant l'ouverture. */
export function assertOpen(settings: StoreSettings, early = false): void {
  const { phase } = saleState(settings);
  if (phase === "closed") {
    throw new StoreError("closed", "Les précommandes sont terminées.", 403);
  }
  if (phase === "upcoming" && !early) {
    throw new StoreError(
      "upcoming",
      `Les précommandes ouvrent le ${formatDateTime(settings.opensAt!)}.`,
      403,
    );
  }
}

type Created = { orderId: string; token: string; paid: boolean; url: string | null };

/**
 * Prend une commande et ouvre la page de paiement Stripe.
 * Tout est revérifié ici : période de vente, prix, tailles, stocks, livraison.
 */
export async function startCheckout(
  input: CheckoutInput,
  origin: string,
  early = false,
): Promise<{ url: string; token: string }> {
  const settings = await getFreshSettings();
  assertOpen(settings, early);
  const api = stripe(); // échoue tôt si Stripe n'est pas configuré
  const base = await db();

  if (input.replaces) await abandonOrder(input.replaces);

  let created: Created;
  try {
    created = await base.tx((tx) => insertOrder(tx, input, settings));
  } catch (e) {
    // Deux envois simultanés de la même commande : le second reprend le premier.
    if (!isUniqueViolation(e)) throw e;
    created = await base.tx((tx) => insertOrder(tx, input, settings));
  }

  const { token } = created;
  if (created.paid) return { url: `${origin}/boutique/confirmation?commande=${token}`, token };
  if (created.url) return { url: created.url, token };

  const order = (await getOrder(base, created.orderId))!;
  const metadata = { source: "fc-littoral", order_id: order.id, order_number: order.number };
  const session = await api.checkout.sessions.create(
    {
      mode: "payment",
      locale: "fr",
      allowed_payment_method_types: ["card"],
      customer_email: order.email,
      client_reference_id: order.number,
      metadata,
      payment_intent_data: { metadata, description: `Commande ${order.number}` },
      expires_at: Math.floor(Date.parse(order.expiresAt) / 1000),
      line_items: [
        ...order.items.map((i) => ({
          quantity: i.quantity,
          price_data: {
            currency: "eur",
            unit_amount: i.unitPriceCents,
            product_data: {
              name: i.name,
              description: `Taille : ${i.size}${printLabel(i) && ` · Flocage : ${printLabel(i)}`}`,
            },
          },
        })),
        ...(order.shippingCents > 0
          ? [
              {
                quantity: 1,
                price_data: {
                  currency: "eur",
                  unit_amount: order.shippingCents,
                  product_data: { name: "Livraison à domicile" },
                },
              },
            ]
          : []),
      ],
      success_url: `${origin}/boutique/confirmation?commande=${order.token}`,
      cancel_url: `${origin}/boutique/annulation?commande=${order.token}`,
    },
    // Même commande + même échéance = même session Stripe, même en cas de renvoi.
    { idempotencyKey: `checkout-${order.id}-${order.expiresAt}` },
  );
  if (!session.url) throw new Error("Session Stripe sans URL");
  await base.query(
    "UPDATE orders SET stripe_session_id = $2, stripe_session_url = $3 WHERE id = $1",
    [order.id, session.id, session.url],
  );
  refreshStorefront(); // les articles réservés peuvent être en quantité limitée
  return { url: session.url, token };
}

async function insertOrder(
  tx: Queryable,
  input: CheckoutInput,
  settings: StoreSettings,
): Promise<Created> {
  // Regroupe les lignes identiques.
  const lines = new Map<string, CheckoutInput["items"][number]>();
  for (const i of input.items) {
    const key = JSON.stringify([i.slug, i.size, i.printName, i.printNumber]);
    const prev = lines.get(key);
    lines.set(key, prev ? { ...prev, quantity: prev.quantity + i.quantity } : { ...i });
  }
  const items = [...lines.values()];

  // Verrouille les produits : deux commandes ne peuvent pas prendre le même stock.
  const slugs = [...new Set(items.map((i) => i.slug))];
  const products = await tx.query(
    `SELECT * FROM products WHERE slug = ANY($1::text[]) AND active AND archived_at IS NULL
     ORDER BY id FOR UPDATE`,
    [slugs],
  );

  const hash = createHash("sha256")
    .update(JSON.stringify([items, input.customer, input.deliveryMode, input.address]))
    .digest("hex");
  const [existing] = await tx.query(
    "SELECT * FROM orders WHERE idempotency_key = $1 FOR UPDATE",
    [input.idempotencyKey],
  );
  if (existing) {
    const alive =
      existing.payment_status === "pending" && new Date(existing.expires_at).getTime() > Date.now();
    if (alive || existing.paid_at) {
      if (existing.payload_hash !== hash) {
        throw new StoreError(
          "conflict",
          "Votre panier a changé pendant l'envoi. Rechargez la page et réessayez.",
          409,
        );
      }
      return {
        orderId: existing.id,
        token: existing.token,
        paid: Boolean(existing.paid_at),
        url: existing.stripe_session_url,
      };
    }
    // Ancienne tentative expirée ou annulée : on libère la clé et on recommence.
    await tx.query("UPDATE orders SET idempotency_key = $2 WHERE id = $1", [
      existing.id,
      `${input.idempotencyKey}:${existing.id}`,
    ]);
  }

  const [{ n: pendingCount }] = await tx.query(
    `SELECT COUNT(*)::int AS n FROM orders
     WHERE email = $1 AND payment_status = 'pending' AND expires_at > now()`,
    [input.customer.email],
  );
  if (pendingCount >= MAX_PENDING_PER_EMAIL) {
    throw new StoreError(
      "too_many_pending",
      "Plusieurs paiements sont déjà ouverts avec cette adresse. Réessayez dans une demi-heure.",
      429,
    );
  }

  const sizes = await tx.query("SELECT * FROM product_sizes WHERE product_id = ANY($1::uuid[])", [
    products.map((p) => p.id),
  ]);
  const reserved = await tx.query(
    `SELECT i.product_id, i.size, SUM(i.quantity - i.refunded_quantity)::int AS n
     FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE i.product_id = ANY($1::uuid[]) AND ${RESERVED_SQL}
     GROUP BY i.product_id, i.size`,
    [products.map((p) => p.id)],
  );

  let itemsCents = 0;
  for (const item of items) {
    const product = products.find((p) => p.slug === item.slug);
    if (!product) {
      throw new StoreError(
        "unavailable",
        "Un article de votre panier n'est plus disponible. Retirez-le pour continuer.",
        409,
      );
    }
    const size = sizes.find((s) => s.product_id === product.id && s.label === item.size);
    if (!size) {
      throw new StoreError(
        "unavailable",
        `${product.name} : la taille « ${item.size} » n'est plus proposée.`,
        409,
      );
    }
    if ((item.printName || item.printNumber) && !product.personalization) {
      throw new StoreError("invalid", `${product.name} ne peut pas être personnalisé.`);
    }
    // Flocage obligatoire : tous les maillots vendus sont personnalisés (CGV, article 7).
    if (product.personalization && !hasPrint(item)) {
      throw new StoreError("print_required", `${product.name} : indiquez un nom ou un numéro à floquer.`);
    }
    const wanted = (sizeOnly: boolean) =>
      items
        .filter((i) => i.slug === item.slug && (!sizeOnly || i.size === item.size))
        .reduce((n, i) => n + i.quantity, 0);
    const taken = (sizeOnly: boolean) =>
      reserved
        .filter((r) => r.product_id === product.id && (!sizeOnly || r.size === item.size))
        .reduce((n, r) => n + r.n, 0);
    for (const [max, sizeOnly] of [
      [size.max_quantity, true],
      [product.max_quantity, false],
    ] as const) {
      if (max == null) continue;
      const left = Math.max(0, max - taken(sizeOnly));
      if (wanted(sizeOnly) > left) {
        const label = sizeOnly ? `${product.name} (${item.size})` : product.name;
        throw new StoreError(
          "out_of_stock",
          left === 0 ? `${label} est épuisé.` : `${label} : il n'en reste que ${left}.`,
          409,
        );
      }
    }
    itemsCents += product.price_cents * item.quantity;
  }

  const shipping = input.deliveryMode === "shipping";
  if (shipping && (!settings.shippingEnabled || settings.shippingFeeCents == null)) {
    throw new StoreError("invalid", "La livraison à domicile n'est pas proposée.");
  }
  if (!shipping && !settings.pickupEnabled) {
    throw new StoreError("invalid", "Le retrait au club n'est pas proposé.");
  }
  const shippingCents = shipping ? settings.shippingFeeCents! : 0;
  const totalCents = itemsCents + shippingCents;
  if (totalCents !== input.expectedTotalCents) {
    throw new StoreError(
      "price_changed",
      "Un prix a changé depuis l'ouverture de la page. Rechargez-la pour voir le nouveau total.",
      409,
    );
  }

  const c = input.customer;
  const [customer] = await tx.query(
    `INSERT INTO customers (email, first_name, last_name, phone) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO UPDATE SET first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name, phone = EXCLUDED.phone, updated_at = now()
     RETURNING id`,
    [c.email, c.firstName, c.lastName, c.phone],
  );
  const token = randomBytes(24).toString("hex");
  const [order] = await tx.query(
    `INSERT INTO orders (token, mode, idempotency_key, payload_hash, customer_id, first_name,
       last_name, email, phone, delivery_mode, address, items_cents, shipping_cents, total_cents,
       expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id, number`,
    [
      token,
      STORE_MODE,
      input.idempotencyKey,
      hash,
      customer.id,
      c.firstName,
      c.lastName,
      c.email,
      c.phone,
      input.deliveryMode,
      shipping ? JSON.stringify(input.address) : null,
      itemsCents,
      shippingCents,
      totalCents,
      new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString(),
    ],
  );
  for (const item of items) {
    const p = products.find((x) => x.slug === item.slug)!;
    await tx.query(
      `INSERT INTO order_items (order_id, product_id, reference, name, size, print_name, print_number,
         quantity, unit_price_cents, commission_cents) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        order.id,
        p.id,
        p.reference,
        p.name,
        item.size,
        item.printName,
        item.printNumber,
        item.quantity,
        p.price_cents,
        p.commission_cents ?? 0,
      ],
    );
  }
  await audit(tx, "client", "commande.creee", { numero: order.number, total: totalCents }, order.id);
  return { orderId: order.id, token, paid: false, url: null };
}

/**
 * Abandonne une commande non payée : ferme d'abord la page de paiement chez
 * Stripe, pour qu'elle ne puisse plus être réglée en double, puis l'annule.
 */
export async function abandonOrder(
  token: string,
  actor: "client" | "admin" = "client",
): Promise<void> {
  const base = await db();
  const [order] = await base.query(
    "SELECT id, stripe_session_id FROM orders WHERE token = $1 AND payment_status = 'pending'",
    [token],
  );
  if (!order) return;
  if (order.stripe_session_id) {
    try {
      await stripe().checkout.sessions.expire(order.stripe_session_id);
    } catch (e) {
      // Déjà payée ou déjà expirée : le webhook fera foi, on ne touche à rien.
      console.warn("[boutique] session non annulable:", e instanceof Error ? e.message : e);
      return;
    }
  }
  await base.tx(async (tx) => {
    const [done] = await tx.query(
      "UPDATE orders SET payment_status = 'cancelled' WHERE id = $1 AND payment_status = 'pending' RETURNING id",
      [order.id],
    );
    if (done) await audit(tx, actor, "commande.annulee", {}, order.id);
  });
  refreshStorefront();
}

/* --------------------- Recalcul après paiement / remboursement --------------------- */

/**
 * Recalcule entièrement une commande payée à partir de ses remboursements et de
 * son éventuel litige : statut, quantités remboursées et commission du club.
 * Rejouable à volonté : seul l'écart est ajouté au journal des commissions.
 *
 * Règle : la commission est due par article payé et non remboursé. Un geste
 * commercial (montant libre) ne la modifie pas ; un remboursement total ou un
 * litige ouvert/perdu l'annule.
 */
export async function recomputeOrder(tx: Queryable, orderId: string): Promise<void> {
  const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
  if (!order?.paid_at) return;
  const refunds = await tx.query(
    "SELECT amount_cents, items FROM refunds WHERE order_id = $1 AND status IN ('pending','succeeded')",
    [orderId],
  );
  const refunded = Math.min(
    order.total_cents,
    refunds.reduce((n, r) => n + r.amount_cents, 0),
  );
  const full = refunded >= order.total_cents;
  const blocked = order.dispute_status === "open" || order.dispute_status === "lost";
  const status = blocked
    ? "disputed"
    : full
      ? "refunded"
      : refunded > 0
        ? "partially_refunded"
        : "paid";
  await tx.query("UPDATE orders SET refunded_cents = $2, payment_status = $3 WHERE id = $1", [
    orderId,
    refunded,
    status,
  ]);

  const items = await tx.query(
    `SELECT i.*, COALESCE((SELECT SUM(c.amount_cents) FROM club_commissions c
       WHERE c.order_item_id = i.id), 0)::int AS booked
     FROM order_items i WHERE i.order_id = $1`,
    [orderId],
  );
  for (const item of items) {
    const asked = refunds
      .flatMap((r) => r.items as { id: string; quantity: number }[])
      .filter((r) => r.id === item.id)
      .reduce((n, r) => n + r.quantity, 0);
    const refundedQty = full ? item.quantity : Math.min(item.quantity, asked);
    await tx.query("UPDATE order_items SET refunded_quantity = $2 WHERE id = $1", [
      item.id,
      refundedQty,
    ]);
    const due = blocked ? 0 : (item.quantity - refundedQty) * item.commission_cents;
    if (due !== item.booked) {
      await tx.query(
        "INSERT INTO club_commissions (order_id, order_item_id, amount_cents) VALUES ($1,$2,$3)",
        [orderId, item.id, due - item.booked],
      );
    }
  }
}
