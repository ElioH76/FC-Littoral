import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { supplierModels, supplierSize } from "@/data/fournisseur";
import { shirtSizes } from "@/data/tailles";
import type { Queryable, Row } from "@/lib/store/db";
import { hasExtras } from "@/lib/store/extras";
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

interface SupplierLine {
  reference: string;
  model: string;
  size: string;
  number: string;
  name: string;
  quantity: number;
}

/**
 * Maillots à fabriquer, en anglais : les articles payés, non remboursés et sans litige,
 * plus ceux ajoutés à la main, dans l'ordre du catalogue puis des tailles.
 */
async function supplierLines(q: Queryable): Promise<SupplierLine[]> {
  const extras = (await hasExtras(q))
    ? `UNION ALL
       SELECT e.product_id, x.reference, e.size, e.print_name, e.print_number, e.quantity
       FROM extra_shirts e JOIN products x ON x.id = e.product_id WHERE e.mode = $1`
    : "";
  const rows = await q.query(
    `SELECT i.reference, p.name AS product, i.size, i.print_name, i.print_number,
       SUM(i.quantity)::int AS quantity,
       MIN(p.sort) AS product_sort,
       MIN(COALESCE(s.sort, 999)) AS size_sort
     FROM (
       SELECT oi.product_id, oi.reference, oi.size, oi.print_name, oi.print_number,
         oi.quantity - oi.refunded_quantity AS quantity
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.mode = $1 AND o.${LIVE}
       ${extras}
     ) i
     JOIN products p ON p.id = i.product_id
     LEFT JOIN product_sizes s ON s.product_id = i.product_id AND s.label = i.size
     GROUP BY i.reference, p.name, i.size, i.print_name, i.print_number
     HAVING SUM(i.quantity) > 0
     ORDER BY product_sort, i.reference, p.name, size_sort, i.size, i.print_number, i.print_name`,
    [STORE_MODE],
  );
  return rows.map((r) => {
    const model = supplierModels[r.reference];
    return {
      reference: r.reference,
      model: model ? `${model.name} - ${model.color}` : r.product,
      size: supplierSize(r.size),
      // Dit en toutes lettres : une case vide passerait pour un oubli.
      number: r.print_number || "(no number)",
      name: r.print_name || "(no name)",
      quantity: r.quantity,
    };
  });
}

/** Commande fournisseur en CSV : tout dans un seul tableau, sans photo. */
export async function supplierCsv(q: Queryable): Promise<Sheet> {
  return {
    name: "Order",
    header: ["Reference", "Model", "Size", "Number", "Name", "Quantity"],
    rows: (await supplierLines(q)).map((l) => [l.reference, l.model, l.size, l.number, l.name, l.quantity]),
  };
}

async function supplierPhoto(reference: string, side: "front" | "back"): Promise<Uint8Array | null> {
  if (!supplierModels[reference]) return null;
  return readFile(path.join(process.cwd(), "data", "fournisseur", `${reference}-${side}.jpg`));
}

/**
 * Commande fournisseur en Excel : un récapitulatif des quantités par taille, puis une
 * feuille par modèle, avec ses photos et chaque maillot à floquer.
 */
export async function supplierSheets(q: Queryable): Promise<Sheet[]> {
  const lines = await supplierLines(q);
  const count = (list: SupplierLine[]) => list.reduce((n, l) => n + l.quantity, 0);
  const pieces = (n: number) => `${n} ${n === 1 ? "piece" : "pieces"}`;
  const models = [...new Set(lines.map((l) => JSON.stringify([l.reference, l.model])))].map((key) => {
    const [reference, model] = JSON.parse(key) as [string, string];
    return { reference, model, lines: lines.filter((l) => l.reference === reference && l.model === model) };
  });
  const sizes = [...new Set([...shirtSizes.map(supplierSize), ...lines.map((l) => l.size)])].filter((s) => lines.some((l) => l.size === s));
  const date = new Date().toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris",
  });
  // Un fichier tiré des commandes de test ne doit jamais partir en fabrication.
  const test = STORE_MODE === "live" ? "" : "TEST, DO NOT PRODUCE - ";

  const thumbs = await Promise.all(models.map((m) => supplierPhoto(m.reference, "front")));
  const summary: Sheet = {
    name: "Summary",
    header: ["Photo", "Model", "Reference", ...sizes, "Total"],
    rows: [
      ...models.map((m) => [
        "",
        m.model,
        m.reference,
        ...sizes.map((s) => count(m.lines.filter((l) => l.size === s)) || ""),
        count(m.lines),
      ]),
      ["", "TOTAL", "", ...sizes.map((s) => count(lines.filter((l) => l.size === s))), count(lines)],
    ],
    layout: {
      intro: [
        { cells: [`${test}FC Littoral - Shirt order`], title: true, height: 28 },
        { cells: [`${date} - ${pieces(count(lines))} in total. Names and numbers: see the sheet of each model.`], height: 20 },
      ],
      widths: [14, 32, 16, ...sizes.map(() => 10), 9],
      rowHeight: 88,
      landscape: true,
      images: thumbs.flatMap((jpeg, i) => (jpeg ? [{ jpeg, col: 0, row: i + 3, width: 86, height: 108 }] : [])),
    },
  };

  const used = new Set(["summary"]);
  const sheets = await Promise.all(
    models.map(async (m): Promise<Sheet> => {
      const [front, back] = [await supplierPhoto(m.reference, "front"), await supplierPhoto(m.reference, "back")];
      return {
        name: m.model,
        header: ["Size", "Number", "Name", "Quantity"],
        rows: m.lines.map((l) => [l.size, l.number, l.name, l.quantity]),
        layout: {
          intro: [
            { cells: [`${test}${m.model}`], title: true, height: 28 },
            { cells: [`Reference ${m.reference} - ${pieces(count(m.lines))}`], height: 20 },
            ...(front && back
              ? [
                  { cells: [], height: 232 },
                  { cells: ["Front", "", "Back (sample name and number: print those of the table)"], height: 24 },
                ]
              : []),
          ],
          widths: [22, 14, 32, 12],
          rowHeight: 20,
          images:
            front && back
              ? [
                  { jpeg: front, col: 0, row: 2, width: 240, height: 300 },
                  { jpeg: back, col: 2, row: 2, width: 240, height: 300 },
                ]
              : [],
        },
      };
    }),
  );
  // Excel : nom de feuille unique, 31 caractères au plus, sans : \ / ? * [ ]
  for (const s of sheets) {
    const base = s.name.replace(/[:\\/?*[\]]/g, "-").replace(/^'+|'+$/g, "").slice(0, 31).trim() || "Model";
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    s.name = name;
  }
  return [summary, ...sheets];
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
