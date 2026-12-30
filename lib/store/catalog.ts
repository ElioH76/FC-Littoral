import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";
import { cache } from "react";

import { preorderProducts } from "@/data/precommande";
import { audit, db, isMissingTable, type Queryable } from "@/lib/store/db";
import { SCHEMA_SQL } from "@/lib/store/schema";
import { STORE_MODE } from "@/lib/store/stripe";
import {
  type AdminProduct,
  type PublicSettings,
  type StoreProduct,
  type StoreSettings,
} from "@/lib/store/types";

export const DEFAULT_SETTINGS: StoreSettings = {
  name: "La boutique du FC Littoral",
  logoUrl: "/logo.png",
  bannerUrl: "/boutique/collection-2026-2027.webp",
  heroTitle: "La boutique du FC Littoral",
  heroSubtitle: "Équipez-vous aux couleurs du club.",
  opensAt: "2027-01-01T17:00:00.000Z", // 1er janvier 2027 à 18h00, heure de Paris
  closesAt: "2027-02-14T22:59:00.000Z", // 14 février 2027 à 23h59, heure de Paris
  override: "auto",
  currency: "EUR",
  minimumQuantity: 20,
  contactEmail: "",
  contactPhone: "",
  notificationEmail: "",
  pickupEnabled: true,
  pickupDetails: "",
  shippingEnabled: false,
  shippingFeeCents: null,
  deliveryEstimate: "",
  legal: {
    sellerName: "Lemnos",
    legalForm: "Micro-entreprise",
    ownerName: "",
    siret: "",
    address: "",
    email: "",
    phone: "",
    vat: "",
    mediator: "",
  },
};

/** Commandes qui occupent du stock : payées, ou paiement encore possible. */
export const RESERVED_SQL = `(o.payment_status IN ('paid','partially_refunded','disputed')
  OR (o.payment_status = 'pending' AND o.expires_at > now()))`;

/* ------------------------------ Paramètres ------------------------------ */

export async function readSettings(q: Queryable): Promise<StoreSettings | null> {
  const [row] = await q.query("SELECT data FROM store_settings WHERE id = 1");
  if (!row) return null;
  const data = row.data as Partial<StoreSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...data,
    legal: { ...DEFAULT_SETTINGS.legal, ...data.legal },
  };
}

export async function writeSettings(q: Queryable, settings: StoreSettings): Promise<void> {
  await q.query(
    `INSERT INTO store_settings (id, data) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [JSON.stringify(settings)],
  );
}

/* ------------------------------- Produits ------------------------------- */

function rest(max: number | null, used: number): number | null {
  return max == null ? null : Math.max(0, max - used);
}

export async function readProducts(q: Queryable): Promise<AdminProduct[]> {
  const [products, sizes, reserved] = [
    await q.query("SELECT * FROM products WHERE archived_at IS NULL ORDER BY sort, name"),
    await q.query("SELECT * FROM product_sizes ORDER BY sort, label"),
    await q.query(
      `SELECT i.product_id, i.size,
         SUM(i.quantity - i.refunded_quantity)::int AS reserved,
         COALESCE(SUM(i.quantity - i.refunded_quantity)
           FILTER (WHERE o.paid_at IS NOT NULL), 0)::int AS sold
       FROM order_items i JOIN orders o ON o.id = i.order_id
       WHERE ${RESERVED_SQL} GROUP BY i.product_id, i.size`,
    ),
  ];
  return products.map((p) => {
    const used = reserved.filter((r) => r.product_id === p.id);
    const total = used.reduce((n, r) => n + r.reserved, 0);
    return {
      id: p.id,
      slug: p.slug,
      reference: p.reference,
      name: p.name,
      description: p.description,
      category: p.category,
      priceCents: p.price_cents,
      commissionCents: p.commission_cents,
      images: p.images,
      personalization: p.personalization,
      maxQuantity: p.max_quantity,
      remaining: rest(p.max_quantity, total),
      active: p.active,
      sort: p.sort,
      soldQuantity: used.reduce((n, r) => n + r.sold, 0),
      sizes: sizes
        .filter((s) => s.product_id === p.id)
        .map((s) => ({
          label: s.label,
          maxQuantity: s.max_quantity,
          remaining: rest(
            s.max_quantity,
            used.filter((r) => r.size === s.label).reduce((n, r) => n + r.reserved, 0),
          ),
        })),
    };
  });
}

/** Maillots payés, non remboursés et sans litige : ce qui compte pour le minimum. */
export async function countShirts(q: Queryable): Promise<number> {
  const [row] = await q.query(
    `SELECT COALESCE(SUM(i.quantity - i.refunded_quantity), 0)::int AS n
     FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
     WHERE o.mode = $1 AND o.payment_status IN ('paid','partially_refunded')
       AND p.category = 'Maillots'`,
    [STORE_MODE],
  );
  return row.n;
}

/* ---------------------------- Initialisation ---------------------------- */

/**
 * Crée les tables puis, si la boutique est vide, y copie le catalogue de départ.
 * Aucune commande ni statistique de démonstration n'est créée.
 */
export async function initStore(): Promise<void> {
  const base = await db();
  await base.exec(SCHEMA_SQL);
  await base.tx(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(760901)");
    if (await readSettings(tx)) return;
    await writeSettings(tx, DEFAULT_SETTINGS);
    let sort = 0;
    for (const p of preorderProducts) {
      const [row] = await tx.query(
        `INSERT INTO products (slug, reference, name, description, category, price_cents,
           commission_cents, images, personalization, active, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10)
         ON CONFLICT (slug) DO NOTHING RETURNING id`,
        [
          p.slug, p.reference, p.name, p.description, p.category, p.priceCents,
          p.commissionCents, JSON.stringify(p.images), p.personalization, sort++,
        ],
      );
      if (!row) continue;
      for (const [i, label] of p.sizes.entries()) {
        await tx.query(
          "INSERT INTO product_sizes (product_id, label, sort) VALUES ($1, $2, $3)",
          [row.id, label, i],
        );
      }
    }
    await audit(tx, "systeme", "boutique.initialisee", { produits: sort });
  });
}

/* --------------------------- Lecture publique --------------------------- */

export interface Storefront {
  settings: PublicSettings;
  products: StoreProduct[];
  /** Maillots déjà commandés, pour situer la vente par rapport au minimum. */
  shirtsSold: number;
}

const TAG = "boutique";

/** Mise à niveau unique : liste provisoire du départ → tailles du fournisseur. */
const OLD_SIZES = ["6 ans", "8 ans", "10 ans", "12 ans", "14 ans", "XS", "S", "M", "L", "XL", "XXL"];

async function upgradeSizes(): Promise<void> {
  await (await db()).tx(async (tx) => {
    for (const { slug, sizes } of preorderProducts) {
      const [product] = await tx.query("SELECT id FROM products WHERE slug = $1 FOR UPDATE", [slug]);
      if (!product) continue;
      const current = await tx.query(
        "SELECT label, max_quantity FROM product_sizes WHERE product_id = $1",
        [product.id],
      );
      // Liste déjà modifiée à la main, ou quantités limitées : on n'y touche pas.
      const untouched =
        current.length === OLD_SIZES.length &&
        current.every((s) => s.max_quantity == null && OLD_SIZES.includes(s.label));
      if (!untouched) continue;
      await tx.query("DELETE FROM product_sizes WHERE product_id = $1", [product.id]);
      for (const [i, label] of sizes.entries()) {
        await tx.query(
          "INSERT INTO product_sizes (product_id, label, sort) VALUES ($1, $2, $3)",
          [product.id, label, i],
        );
      }
      await audit(tx, "systeme", "produit.modifie", { produit: slug, tailles: "fournisseur" });
    }
  });
}

async function loadStorefront(): Promise<Storefront | null> {
  const base = await db();
  let settings: StoreSettings | null = null;
  try {
    settings = await readSettings(base);
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
  if (!settings) {
    // En local, la base se crée toute seule ; en ligne, c'est l'admin qui le fait.
    if (process.env.NODE_ENV === "production") return null;
    await initStore();
    settings = (await readSettings(base))!;
  }
  await upgradeSizes();
  const { notificationEmail: _private, ...publicSettings } = settings;
  const products = (await readProducts(base)).filter((p) => p.active);
  return {
    settings: publicSettings,
    shirtsSold: await countShirts(base),
    // On retire explicitement ce que le public n'a pas à connaître (commission…).
    products: products.map((p) => ({
      id: p.id,
      slug: p.slug,
      reference: p.reference,
      name: p.name,
      description: p.description,
      category: p.category,
      priceCents: p.priceCents,
      images: p.images,
      personalization: p.personalization,
      remaining: p.remaining,
      sort: p.sort,
      sizes: p.sizes.map(({ label, remaining }) => ({ label, remaining, maxQuantity: null })),
    })),
  };
}

const cachedStorefront = unstable_cache(loadStorefront, ["boutique-vitrine-3"], {
  tags: [TAG],
  revalidate: 3600,
});

/**
 * Vitrine publique, mise en cache et invalidée à chaque changement : afficher la
 * boutique ne réveille ni la base ni (le plus souvent) une fonction Vercel.
 * `null` = boutique non initialisée (ou base injoignable pendant le build).
 */
export const getStorefront = cache(async (): Promise<Storefront | null> => {
  try {
    return await cachedStorefront();
  } catch (e) {
    console.error("[boutique] vitrine indisponible:", e);
    // En ligne, on laisse remonter l'erreur : Next garde alors la dernière page
    // valide au lieu de mettre « indisponible » en cache pour une heure.
    if (process.env.NEXT_PHASE !== "phase-production-build") throw e;
    return null;
  }
});

export function refreshStorefront(): void {
  revalidateTag(TAG);
}

/** Paramètres et catalogue lus directement en base (admin, prise de commande). */
export async function getFreshSettings(): Promise<StoreSettings> {
  const settings = await readSettings(await db());
  if (!settings) throw new Error("Boutique non initialisée");
  return settings;
}

