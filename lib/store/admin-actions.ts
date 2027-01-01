import "server-only";

import { z } from "zod";

import {
  initStore,
  readSettings,
  refreshStorefront,
  writeSettings,
} from "@/lib/store/catalog";
import { cancelCampaign, cancelCampaignSchema } from "@/lib/store/campaign";
import { changeContact, changeContactSchema, changeItem, changeItemSchema } from "@/lib/store/changes";
import { audit, db, isUniqueViolation } from "@/lib/store/db";
import { deliverEmails, queueStageEmail } from "@/lib/store/emails";
import { StoreError } from "@/lib/store/errors";
import { addExtra, extraSchema, removeExtra } from "@/lib/store/extras";
import { formatCents } from "@/lib/store/format";
import { refundOrder, refundSchema, resumeRefunds } from "@/lib/store/refunds";
import { getOrder } from "@/lib/store/orders";
import {
  advanceOrders,
  advanceSchema,
  ensureStageSchema,
  sendEmails,
  sendEmailsSchema,
  stageReached,
} from "@/lib/store/stages";
import { STORE_MODE } from "@/lib/store/stripe";
import { CATEGORIES, ONE_SIZE } from "@/lib/store/types";

/**
 * Actions de l'espace admin. La route `/api/admin/boutique/[action]` vérifie la
 * session AVANT d'appeler ces fonctions ; chaque entrée est validée ici.
 */

/** Pages de la boutique : un produit ne peut pas prendre leur adresse. */
const RESERVED_SLUGS = [
  "panier", "commande", "confirmation", "annulation",
  "cgv", "confidentialite", "mentions-legales", "retractation", "test",
];

/** Image du site (/…) ou envoyée depuis l'admin (Vercel Blob) : seuls hôtes autorisés. */
const imageUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^(\/(?!\/)|https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/)/, "Adresse d'image invalide.");
const optionalText = (max: number) => z.string().trim().max(max);
const optionalEmail = z.union([z.literal(""), z.email("Adresse e-mail invalide.")]);
const quantity = z.number().int().min(0).max(100_000).nullable();
const day = z.iso.date("Date invalide.");
const amount = (label: string) =>
  z
    .number(`${label} : montant invalide.`)
    .int(`${label} : montant invalide.`)
    .min(0, `${label} : montant invalide.`)
    .max(1_000_000, `${label} : montant trop élevé.`);

const productSchema = z.object({
  id: z.uuid().nullable(),
  name: z.string().trim().min(1, "Le nom est obligatoire.").max(120),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Adresse de page invalide (lettres, chiffres, tirets).")
    .max(100)
    .refine((s) => !RESERVED_SLUGS.includes(s), "Cette adresse de page est réservée."),
  reference: z.string().trim().min(1, "La référence interne est obligatoire.").max(60),
  description: optionalText(2000),
  category: z.enum(CATEGORIES as [string, ...string[]]),
  priceCents: amount("Prix").min(50, "Prix : 0,50 € minimum (limite Stripe)."),
  commissionCents: amount("Commission").nullable(),
  images: z.array(imageUrl).max(10, "10 photos maximum."),
  personalization: z.boolean(),
  maxQuantity: quantity,
  active: z.boolean(),
  sort: z.number().int().min(0).max(9999),
  sizes: z
    .array(z.object({ label: z.string().trim().min(1).max(40), maxQuantity: quantity }))
    .max(40)
    .refine(
      (s) => new Set(s.map((x) => x.label.toLowerCase())).size === s.length,
      "Une taille est en double.",
    ),
});

const settingsSchema = z
  .object({
    name: z.string().trim().min(1, "Le nom de la boutique est obligatoire.").max(80),
    logoUrl: imageUrl,
    bannerUrl: imageUrl,
    heroTitle: z.string().trim().min(1, "Le titre est obligatoire.").max(120),
    heroSubtitle: optionalText(200),
    opensAt: z.iso.datetime().nullable(),
    closesAt: z.iso.datetime().nullable(),
    override: z.enum(["auto", "open", "closed"]),
    currency: z.literal("EUR"),
    minimumQuantity: z
      .number("Minimum de maillots : nombre entier attendu.")
      .int("Minimum de maillots : nombre entier attendu.")
      .min(0, "Minimum de maillots : nombre entier attendu.")
      .max(10_000, "Minimum de maillots trop élevé."),
    contactEmail: optionalEmail,
    contactPhone: optionalText(40),
    notificationEmail: optionalEmail,
    pickupEnabled: z.boolean(),
    pickupDetails: optionalText(300),
    shippingEnabled: z.boolean(),
    shippingFeeCents: amount("Frais de livraison").nullable(),
    deliveryEstimate: optionalText(300),
    legal: z.object({
      sellerName: z.string().trim().min(1, "Le nom du vendeur est obligatoire.").max(120),
      legalForm: optionalText(120),
      ownerName: optionalText(120),
      siret: z
        .string()
        .trim()
        .transform((s) => s.replace(/\s/g, ""))
        .refine((s) => s === "" || /^\d{14}$/.test(s), "SIRET : 14 chiffres attendus."),
      address: optionalText(300),
      email: optionalEmail,
      phone: optionalText(40),
      vat: optionalText(200),
      mediator: optionalText(500),
    }),
  })
  .refine((s) => !s.opensAt || !s.closesAt || s.opensAt < s.closesAt, {
    message: "La date d'ouverture doit précéder la fermeture.",
  })
  .refine((s) => !s.shippingEnabled || s.shippingFeeCents != null, {
    message: "Indique les frais de livraison (0 si offerts) avant d'activer la livraison.",
  })
  .refine((s) => s.pickupEnabled || s.shippingEnabled, {
    message: "Active au moins un mode de livraison.",
  });

const idSchema = z.object({ id: z.uuid() });

export const adminActions: Record<string, (body: unknown) => Promise<object | void>> = {
  async init() {
    await initStore();
    refreshStorefront();
  },

  async "save-product"(body) {
    const p = productSchema.parse(body);
    if (p.commissionCents != null && p.commissionCents > p.priceCents) {
      throw new StoreError("invalid", "La commission ne peut pas dépasser le prix.");
    }
    const base = await db();
    const values = [
      p.slug, p.reference, p.name, p.description, p.category, p.priceCents, p.commissionCents,
      JSON.stringify(p.images), p.personalization, p.maxQuantity, p.active, p.sort,
    ];
    try {
      await base.tx(async (tx) => {
        const [row] = p.id
          ? await tx.query(
              `UPDATE products SET slug=$1, reference=$2, name=$3, description=$4, category=$5,
                 price_cents=$6, commission_cents=$7, images=$8, personalization=$9,
                 max_quantity=$10, active=$11, sort=$12, updated_at=now()
               WHERE id = $13 AND archived_at IS NULL RETURNING id`,
              [...values, p.id],
            )
          : await tx.query(
              `INSERT INTO products (slug, reference, name, description, category, price_cents,
                 commission_cents, images, personalization, max_quantity, active, sort)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
              values,
            );
        if (!row) throw new StoreError("not_found", "Produit introuvable.", 404);
        // Les commandes gardent leur taille en texte : on peut réécrire la liste.
        await tx.query("DELETE FROM product_sizes WHERE product_id = $1", [row.id]);
        const sizes = p.sizes.length > 0 ? p.sizes : [{ label: ONE_SIZE, maxQuantity: null }];
        for (const [i, s] of sizes.entries()) {
          await tx.query(
            "INSERT INTO product_sizes (product_id, label, max_quantity, sort) VALUES ($1,$2,$3,$4)",
            [row.id, s.label, s.maxQuantity, i],
          );
        }
        await audit(tx, "admin", p.id ? "produit.modifie" : "produit.cree", {
          nom: p.name,
          prix: p.priceCents,
          commission: p.commissionCents,
          actif: p.active,
        });
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new StoreError("duplicate", "Un produit utilise déjà ce nom de page ou cette référence.");
      }
      throw e;
    }
    refreshStorefront();
  },

  async "delete-product"(body) {
    const { id } = idSchema.parse(body);
    await (await db()).tx(async (tx) => {
      // Archivé et non effacé : les commandes passées y font référence. L'adresse
      // et la référence sont libérées pour un futur produit.
      const [row] = await tx.query(
        `UPDATE products SET archived_at = now(), active = false,
           slug = slug || '--' || id, reference = reference || '--' || id
         WHERE id = $1 AND archived_at IS NULL RETURNING name`,
        [id],
      );
      if (!row) throw new StoreError("not_found", "Produit introuvable.", 404);
      await audit(tx, "admin", "produit.supprime", { nom: row.name });
    });
    refreshStorefront();
  },

  async "order-status"(body) {
    const input = z
      .object({
        id: z.uuid(),
        prepStatus: z.enum(["a_preparer", "en_preparation", "prete"]),
        deliveryStatus: z.enum(["en_attente", "expediee", "disponible", "terminee"]),
      })
      .parse(body);
    await ensureStageSchema();
    await (await db()).tx(async (tx) => {
      const [before] = await tx.query(
        "SELECT * FROM orders WHERE id = $1 AND paid_at IS NOT NULL FOR UPDATE",
        [input.id],
      );
      if (!before) throw new StoreError("not_paid", "Seule une commande payée peut être préparée.");
      if (input.deliveryStatus === "disponible" && before.delivery_mode !== "pickup") {
        throw new StoreError("invalid", "Commande livrée à domicile : elle ne se retire pas au stade.");
      }
      await tx.query("UPDATE orders SET prep_status = $2, delivery_status = $3 WHERE id = $1", [
        input.id,
        input.prepStatus,
        input.deliveryStatus,
      ]);
      const stage = stageReached(
        { prep: before.prep_status, delivery: before.delivery_status },
        { prep: input.prepStatus, delivery: input.deliveryStatus },
      );
      const live = ["paid", "partially_refunded"].includes(before.payment_status);
      const [order, settings] = [await getOrder(tx, input.id), await readSettings(tx)];
      if (stage && live && order?.email && settings) await queueStageEmail(tx, order, stage, settings);
      await audit(
        tx,
        "admin",
        "commande.suivi",
        { preparation: input.prepStatus, livraison: input.deliveryStatus },
        input.id,
      );
    });
    await deliverEmails(input.id);
  },

  /** Étape suivante pour toutes les commandes ; les e-mails partent ensuite par lots. */
  async "advance-orders"(body) {
    return advanceOrders(advanceSchema.parse(body));
  },
  async "send-emails"(body) {
    return sendEmails(sendEmailsSchema.parse(body));
  },

  async refund(body) {
    await refundOrder(refundSchema.parse(body));
  },

  async "sync-refunds"(body) {
    await resumeRefunds(idSchema.parse(body).id);
  },

  /** Rembourse un lot de commandes ; l'écran rappelle jusqu'à la fin. */
  async "cancel-campaign"(body) {
    return cancelCampaign(cancelCampaignSchema.parse(body));
  },

  async "change-item"(body) {
    await changeItem(changeItemSchema.parse(body));
  },

  async "change-contact"(body) {
    await changeContact(changeContactSchema.parse(body));
  },

  async "resend-emails"(body) {
    const { id } = idSchema.parse(body);
    await deliverEmails(id, true);
    await audit(await db(), "admin", "emails.relances", {}, id);
  },

  /** RGPD : efface l'identité du client, garde les montants (obligation comptable). */
  async anonymize(body) {
    const { id } = idSchema.parse(body);
    await (await db()).tx(async (tx) => {
      const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id]);
      if (!order) throw new StoreError("not_found", "Commande introuvable.", 404);
      const active = order.paid_at
        ? order.delivery_status !== "terminee" && order.payment_status !== "refunded"
        : order.payment_status === "pending" && new Date(order.expires_at).getTime() > Date.now();
      if (active) {
        throw new StoreError("active", "Commande en cours : attends qu'elle soit terminée ou remboursée.");
      }
      await tx.query(
        `UPDATE orders SET first_name = 'Client', last_name = 'anonymisé', email = '', phone = '',
           address = NULL, customer_id = NULL, anonymized_at = now() WHERE id = $1`,
        [id],
      );
      await tx.query("DELETE FROM emails WHERE order_id = $1", [id]);
      await tx.query(
        "DELETE FROM customers c WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = c.id)",
        [order.customer_id],
      );
      await audit(tx, "admin", "commande.anonymisee", {}, id);
    });
  },

  /**
   * Supprime une commande ENTIÈREMENT remboursée (essai de l'admin, par exemple).
   * Le numéro doit être retapé. Stripe garde le paiement et le remboursement ; le
   * journal garde de quoi les retrouver, sans donnée client.
   */
  async "delete-order"(body) {
    const { id, number } = idSchema.extend({ number: z.string().trim().max(40) }).parse(body);
    await (await db()).tx(async (tx) => {
      const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id]);
      if (!order) throw new StoreError("not_found", "Commande introuvable.", 404);
      if (number.toUpperCase() !== order.number) {
        throw new StoreError("wrong_number", "Le numéro tapé n'est pas celui de cette commande.");
      }
      if (order.payment_status !== "refunded" || order.dispute_status) {
        throw new StoreError(
          "not_refunded",
          "Seule une commande entièrement remboursée, sans litige, peut être supprimée.",
        );
      }
      // « En cours » chez Stripe peut encore échouer : le client ne serait alors pas remboursé.
      const refunds = await tx.query("SELECT amount_cents, status FROM refunds WHERE order_id = $1", [id]);
      const done = refunds.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amount_cents, 0);
      if (done < order.total_cents || refunds.some((r) => ["requested", "pending"].includes(r.status))) {
        throw new StoreError(
          "refund_pending",
          "Le remboursement n'est pas encore terminé chez Stripe. Utilise « Synchroniser avec Stripe », puis réessaie.",
        );
      }
      const [payment] = await tx.query("SELECT stripe_payment_intent_id FROM payments WHERE order_id = $1", [id]);
      for (const table of ["club_commissions", "refunds", "payments", "emails", "audit_log"]) {
        await tx.query(`DELETE FROM ${table} WHERE order_id = $1`, [id]);
      }
      await tx.query("DELETE FROM orders WHERE id = $1", [id]); // ses articles partent avec
      await tx.query(
        "DELETE FROM customers c WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM orders WHERE customer_id = c.id)",
        [order.customer_id],
      );
      await audit(tx, "admin", "commande.supprimee", {
        resume: `${order.number}, ${formatCents(order.total_cents)} remboursés`,
        paiement: payment?.stripe_payment_intent_id ?? null,
      });
    });
    refreshStorefront();
  },

  async "add-extra"(body) {
    await addExtra(extraSchema.parse(body));
  },

  async "remove-extra"(body) {
    await removeExtra(idSchema.parse(body).id);
  },

  async "add-transfer"(body) {
    const t = z
      .object({
        date: day,
        amountCents: amount("Montant").min(1, "Montant : obligatoire."),
        reference: z.string().trim().min(1, "La référence du virement est obligatoire.").max(120),
        periodFrom: day,
        periodTo: day,
      })
      .refine((v) => v.periodFrom <= v.periodTo, "La période est inversée.")
      .parse(body);
    await (await db()).tx(async (tx) => {
      await tx.query(
        `INSERT INTO commission_transfers (mode, transfer_date, amount_cents, reference,
           period_from, period_to) VALUES ($1,$2,$3,$4,$5,$6)`,
        [STORE_MODE, t.date, t.amountCents, t.reference, t.periodFrom, t.periodTo],
      );
      await audit(tx, "admin", "reversement.enregistre", t);
    });
  },

  async "cancel-transfer"(body) {
    const { id } = idSchema.parse(body);
    await (await db()).tx(async (tx) => {
      const [row] = await tx.query(
        `UPDATE commission_transfers SET cancelled_at = now()
         WHERE id = $1 AND cancelled_at IS NULL RETURNING reference, amount_cents`,
        [id],
      );
      if (!row) throw new StoreError("not_found", "Reversement introuvable.", 404);
      await audit(tx, "admin", "reversement.annule", row);
    });
  },

  async "save-settings"(body) {
    const next = settingsSchema.parse(body);
    await (await db()).tx(async (tx) => {
      const prev = await readSettings(tx);
      await writeSettings(tx, next);
      await audit(tx, "admin", "parametres.modifies", {
        etat: next.override,
        ouverture: next.opensAt,
        fermeture: next.closesAt,
        etatPrecedent: prev?.override ?? null,
        fermeturePrecedente: prev?.closesAt ?? null,
      });
    });
    refreshStorefront();
  },

  /** Ouvre, ferme ou rend la main aux dates, sans toucher aux autres réglages. */
  async "set-state"(body) {
    const { override } = z.object({ override: z.enum(["auto", "open", "closed"]) }).parse(body);
    await (await db()).tx(async (tx) => {
      const prev = await readSettings(tx);
      if (!prev) throw new StoreError("not_found", "Boutique non initialisée.", 404);
      await writeSettings(tx, { ...prev, override });
      await audit(tx, "admin", "boutique.etat", { avant: prev.override, apres: override });
    });
    refreshStorefront();
  },
};
