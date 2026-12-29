import "server-only";

import type { Queryable, Row } from "@/lib/store/db";
import { formatShort } from "@/lib/store/format";
import { hydrateOrders } from "@/lib/store/orders";
import { STORE_MODE } from "@/lib/store/stripe";
import {
  DELIVERY_LABELS,
  DELIVERY_MODE_LABELS,
  PAYMENT_LABELS,
  PREP_LABELS,
  type StoreOrder,
} from "@/lib/store/types";
import type { Sheet } from "@/lib/store/spreadsheet";

/* ------------------------------ Statistiques ------------------------------ */

export interface StoreStats {
  paidOrders: number;
  pendingOrders: number;
  revenueCents: number;
  refundedCents: number;
  refundCount: number;
  itemsSold: number;
  averageCents: number;
  commissionCents: number;
  transferredCents: number;
  dueCents: number;
}

export async function getStats(q: Queryable): Promise<StoreStats> {
  const [row] = await q.query(
    `SELECT
      (SELECT COUNT(*) FROM orders WHERE mode = $1 AND paid_at IS NOT NULL)::int AS paid_orders,
      (SELECT COUNT(*) FROM orders WHERE mode = $1 AND payment_status = 'pending'
         AND expires_at > now())::int AS pending_orders,
      (SELECT COALESCE(SUM(total_cents), 0) FROM orders
         WHERE mode = $1 AND paid_at IS NOT NULL)::int AS revenue,
      (SELECT COALESCE(SUM(refunded_cents), 0) FROM orders WHERE mode = $1)::int AS refunded,
      (SELECT COUNT(*) FROM refunds r JOIN orders o ON o.id = r.order_id
         WHERE o.mode = $1 AND r.status IN ('pending','succeeded'))::int AS refund_count,
      (SELECT COALESCE(SUM(i.quantity - i.refunded_quantity), 0) FROM order_items i
         JOIN orders o ON o.id = i.order_id
         WHERE o.mode = $1 AND o.paid_at IS NOT NULL
           AND o.payment_status <> 'disputed')::int AS items_sold,
      (SELECT COALESCE(SUM(c.amount_cents), 0) FROM club_commissions c
         JOIN orders o ON o.id = c.order_id WHERE o.mode = $1)::int AS commission,
      (SELECT COALESCE(SUM(amount_cents), 0) FROM commission_transfers
         WHERE mode = $1 AND cancelled_at IS NULL)::int AS transferred`,
    [STORE_MODE],
  );
  return {
    paidOrders: row.paid_orders,
    pendingOrders: row.pending_orders,
    revenueCents: row.revenue,
    refundedCents: row.refunded,
    refundCount: row.refund_count,
    itemsSold: row.items_sold,
    averageCents: row.paid_orders ? Math.round(row.revenue / row.paid_orders) : 0,
    commissionCents: row.commission,
    transferredCents: row.transferred,
    dueCents: row.commission - row.transferred,
  };
}

/** Commission par produit, sur les articles payés et non remboursés. */
export async function getCommissionByProduct(q: Queryable) {
  return q.query<{ name: string; reference: string; quantity: number; amount: number }>(
    `SELECT i.reference, MAX(i.name) AS name,
       SUM(CASE WHEN o.payment_status = 'disputed' THEN 0
         ELSE i.quantity - i.refunded_quantity END)::int AS quantity,
       SUM((SELECT COALESCE(SUM(c.amount_cents), 0) FROM club_commissions c
         WHERE c.order_item_id = i.id))::int AS amount
     FROM order_items i JOIN orders o ON o.id = i.order_id
     WHERE o.mode = $1 AND o.paid_at IS NOT NULL
     GROUP BY i.reference ORDER BY amount DESC, name`,
    [STORE_MODE],
  );
}

export async function getTransfers(q: Queryable) {
  return q.query<{
    id: string;
    transfer_date: string;
    amount_cents: number;
    reference: string;
    period_from: string;
    period_to: string;
    cancelled: boolean;
  }>(
    `SELECT id, transfer_date::text, amount_cents, reference, period_from::text, period_to::text,
       cancelled_at IS NOT NULL AS cancelled
     FROM commission_transfers WHERE mode = $1 ORDER BY transfer_date DESC, created_at DESC`,
    [STORE_MODE],
  );
}

/* ------------------------------ Commandes ------------------------------ */

const LIVE = "payment_status IN ('paid','partially_refunded')";

export const ORDER_FILTERS = {
  toutes: { label: "Toutes", sql: "true" },
  payees: { label: "Payées", sql: LIVE },
  attente: { label: "En attente", sql: "payment_status = 'pending' AND expires_at > now()" },
  remboursees: { label: "Remboursées", sql: "refunded_cents > 0" },
  a_preparer: {
    label: "À préparer",
    sql: `${LIVE} AND prep_status <> 'prete' AND delivery_status = 'en_attente'`,
  },
  expediees: { label: "Expédiées", sql: "delivery_status = 'expediee'" },
  a_retirer: { label: "À retirer", sql: "delivery_status = 'disponible'" },
  terminees: { label: "Terminées", sql: "delivery_status = 'terminee'" },
} as const;

export type OrderFilter = keyof typeof ORDER_FILTERS;
export const ORDERS_PER_PAGE = 50;

export async function listOrders(
  q: Queryable,
  filter: OrderFilter,
  search: string,
  page: number,
): Promise<{ orders: StoreOrder[]; total: number }> {
  const where = `mode = $1 AND ${ORDER_FILTERS[filter].sql}
    AND ($2 = '' OR concat_ws(' ', number, first_name, last_name, email) ILIKE '%' || $2 || '%')`;
  // % et _ sont des jokers SQL : on les neutralise dans la recherche.
  const params = [STORE_MODE, search.replace(/[\\%_]/g, "\\$&")];
  const [{ n }] = await q.query(`SELECT COUNT(*)::int AS n FROM orders WHERE ${where}`, params);
  const rows = await q.query(
    `SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
    [...params, ORDERS_PER_PAGE, (page - 1) * ORDERS_PER_PAGE],
  );
  return { orders: await hydrateOrders(q, rows), total: n };
}

/* -------------------------------- Exports -------------------------------- */

/**
 * Récapitulatif fournisseur : uniquement les articles payés, non remboursés et
 * sans litige. Feuille 1 = une ligne par taille, feuille 2 = tableau des tailles,
 * feuille 3 = flocages (nom et numéro) à réaliser.
 */
export async function supplierSheets(q: Queryable): Promise<Sheet[]> {
  const rows = await q.query(
    `SELECT i.reference, i.name, i.size, i.print_name, i.print_number,
       SUM(i.quantity - i.refunded_quantity)::int AS quantity,
       MIN(p.sort) AS product_sort,
       MIN(COALESCE(s.sort, 999)) AS size_sort
     FROM order_items i
     JOIN orders o ON o.id = i.order_id
     JOIN products p ON p.id = i.product_id
     LEFT JOIN product_sizes s ON s.product_id = i.product_id AND s.label = i.size
     WHERE o.mode = $1 AND o.${LIVE}
     GROUP BY i.reference, i.name, i.size, i.print_name, i.print_number
     HAVING SUM(i.quantity - i.refunded_quantity) > 0
     ORDER BY product_sort, i.name, size_sort, i.size, i.print_name, i.print_number`,
    [STORE_MODE],
  );

  const bySize = new Map<string, Row>();
  const byProduct = new Map<string, { reference: string; name: string; sizes: Map<string, number> }>();
  for (const r of rows) {
    const sizeKey = JSON.stringify([r.reference, r.name, r.size]);
    const line = bySize.get(sizeKey);
    if (line) line.quantity += r.quantity;
    else bySize.set(sizeKey, { ...r });
    const productKey = JSON.stringify([r.reference, r.name]);
    const product = byProduct.get(productKey) ?? {
      reference: r.reference,
      name: r.name,
      sizes: new Map<string, number>(),
    };
    product.sizes.set(r.size, (product.sizes.get(r.size) ?? 0) + r.quantity);
    byProduct.set(productKey, product);
  }
  const total = (sizes: Map<string, number>) => [...sizes.values()].reduce((a, b) => a + b, 0);
  const lines = [...bySize.values()];
  const sizeOrder = new Map<string, number>();
  for (const l of lines) {
    sizeOrder.set(l.size, Math.min(sizeOrder.get(l.size) ?? 999, l.size_sort));
  }
  const allSizes = [...sizeOrder].sort((a, b) => a[1] - b[1]).map(([s]) => s);

  return [
    {
      name: "Commande fournisseur",
      header: ["Référence produit", "Produit", "Taille", "Quantité", "Total du produit"],
      rows: lines.map((l) => [
        l.reference,
        l.name,
        l.size,
        l.quantity,
        total(byProduct.get(JSON.stringify([l.reference, l.name]))!.sizes),
      ]),
    },
    {
      name: "Pièces par taille",
      header: ["Référence produit", "Produit", ...allSizes, "Total"],
      rows: [...byProduct.values()].map((p) => [
        p.reference,
        p.name,
        ...allSizes.map((s) => p.sizes.get(s) ?? 0),
        total(p.sizes),
      ]),
    },
    {
      name: "Flocages",
      header: ["Référence produit", "Produit", "Taille", "Nom floqué", "Numéro", "Quantité"],
      rows: rows
        .filter((r) => r.print_name || r.print_number)
        .map((r) => [r.reference, r.name, r.size, r.print_name, r.print_number, r.quantity]),
    },
  ];
}

/** Export détaillé : une ligne par article de chaque commande payée. */
export async function detailSheets(q: Queryable): Promise<Sheet[]> {
  const rows = await q.query(
    "SELECT * FROM orders WHERE mode = $1 AND paid_at IS NOT NULL ORDER BY created_at",
    [STORE_MODE],
  );
  const orders = await hydrateOrders(q, rows);
  return [
    {
      name: "Commandes",
      header: [
        "N° commande", "Date", "Nom", "Prénom", "E-mail", "Téléphone", "Mode de livraison",
        "Adresse", "Référence produit", "Produit", "Taille", "Nom floqué", "Numéro", "Quantité",
        "Quantité remboursée", "Prix unitaire (€)", "Total commande (€)", "Remboursé (€)",
        "Paiement", "Préparation", "Livraison",
      ],
      rows: orders.flatMap((o) =>
        o.items.map((i) => [
          o.number,
          formatShort(o.createdAt),
          o.lastName,
          o.firstName,
          o.email,
          o.phone,
          DELIVERY_MODE_LABELS[o.deliveryMode],
          o.address
            ? [o.address.line1, o.address.line2, `${o.address.postalCode} ${o.address.city}`]
                .filter(Boolean)
                .join(", ")
            : "",
          i.reference,
          i.name,
          i.size,
          i.printName,
          i.printNumber,
          i.quantity,
          i.refundedQuantity,
          i.unitPriceCents / 100,
          o.totalCents / 100,
          o.refundedCents / 100,
          PAYMENT_LABELS[o.paymentStatus],
          PREP_LABELS[o.prepStatus],
          DELIVERY_LABELS[o.deliveryStatus],
        ]),
      ),
    },
  ];
}
