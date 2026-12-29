import "server-only";

import Stripe from "stripe";
import { z } from "zod";

import { readSettings, refreshStorefront } from "@/lib/store/catalog";
import { audit, db, type Row } from "@/lib/store/db";
import { deliverEmails, queueRefundEmail } from "@/lib/store/emails";
import { StoreError } from "@/lib/store/errors";
import { formatCents } from "@/lib/store/format";
import { getOrder, recomputeOrder } from "@/lib/store/orders";
import { stripe } from "@/lib/store/stripe";

export const refundSchema = z.object({
  orderId: z.uuid(),
  /** Identifiant généré par l'écran : un double clic ne rembourse qu'une fois. */
  requestId: z.uuid(),
  /** Tout ce qui n'est pas encore remboursé. */
  full: z.boolean(),
  items: z.array(z.object({ id: z.uuid(), quantity: z.number().int().min(1) })).max(50),
  /** Montant libre en plus des articles (livraison, geste commercial). */
  extraCents: z.number().int().min(0),
  reason: z.string().trim().max(300),
});

/** Lance un remboursement chez Stripe (mode test), puis synchronise la commande. */
export async function refundOrder(
  input: z.infer<typeof refundSchema>,
  { campaign = false } = {},
): Promise<void> {
  stripe(); // échoue tôt si Stripe TEST n'est pas configuré
  const base = await db();

  const request = await base.tx(async (tx) => {
    const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [
      input.orderId,
    ]);
    if (!order?.paid_at) throw new StoreError("not_paid", "Cette commande n'est pas payée.");
    if (order.payment_status === "disputed") {
      throw new StoreError("disputed", "Commande en litige : à traiter dans Stripe.");
    }
    const [payment] = await tx.query("SELECT * FROM payments WHERE order_id = $1", [order.id]);
    const [dup] = await tx.query("SELECT * FROM refunds WHERE id = $1", [input.requestId]);
    if (dup) return { amount: dup.amount_cents as number, paymentIntent: payment.stripe_payment_intent_id as string };

    // Les demandes encore sans réponse de Stripe comptent aussi comme engagées.
    const active = await tx.query(
      "SELECT amount_cents, items FROM refunds WHERE order_id = $1 AND status <> 'failed'",
      [order.id],
    );
    const left = order.total_cents - active.reduce((n, r) => n + r.amount_cents, 0);
    let total = left;
    if (!input.full) {
      const items = await tx.query("SELECT * FROM order_items WHERE order_id = $1", [order.id]);
      total = input.extraCents;
      if (new Set(input.items.map((i) => i.id)).size !== input.items.length) {
        throw new StoreError("invalid", "Article en double dans la demande.");
      }
      for (const wanted of input.items) {
        const item = items.find((i) => i.id === wanted.id);
        const already = active
          .flatMap((r) => r.items as { id: string; quantity: number }[])
          .filter((r) => r.id === wanted.id)
          .reduce((n, r) => n + r.quantity, 0);
        if (!item || already + wanted.quantity > item.quantity) {
          throw new StoreError("invalid", "Quantité à rembourser supérieure à la commande.");
        }
        total += item.unit_price_cents * wanted.quantity;
      }
    }
    if (total <= 0) throw new StoreError("invalid", "Montant à rembourser nul.");
    if (total > left) {
      throw new StoreError("invalid", `Il ne reste que ${formatCents(left)} remboursables.`);
    }
    await tx.query(
      `INSERT INTO refunds (id, order_id, amount_cents, items, status, reason, campaign)
       VALUES ($1,$2,$3,$4,'requested',$5,$6)`,
      [
        input.requestId,
        order.id,
        total,
        JSON.stringify(input.full ? [] : input.items),
        input.reason,
        campaign,
      ],
    );
    await audit(tx, "admin", "remboursement.demande", { montant: total, motif: input.reason }, order.id);
    return { amount: total, paymentIntent: payment.stripe_payment_intent_id as string };
  });

  await sendRefund(input.orderId, input.requestId, request);
  await syncRefunds(input.orderId, "admin");
}

/** Transmet une demande enregistrée à Stripe. Même identifiant = un seul remboursement. */
async function sendRefund(
  orderId: string,
  refundId: string,
  { amount, paymentIntent }: { amount: number; paymentIntent: string },
): Promise<void> {
  try {
    await stripe().refunds.create(
      {
        payment_intent: paymentIntent,
        amount,
        metadata: { source: "fc-littoral", refund_id: refundId, order_id: orderId },
      },
      { idempotencyKey: `refund-${refundId}` },
    );
  } catch (e) {
    const base = await db();
    if (e instanceof Stripe.errors.StripeInvalidRequestError) {
      await base.query("UPDATE refunds SET status = 'failed' WHERE id = $1 AND status = 'requested'", [
        refundId,
      ]);
      await audit(base, "stripe", "remboursement.refuse", { message: e.message }, orderId);
      throw new StoreError("refund_refused", `Stripe a refusé le remboursement : ${e.message}`, 502);
    }
    // Réponse incertaine (réseau) : la demande reste ouverte et pourra être reprise.
    console.error("[boutique] remboursement incertain:", e);
    throw new StoreError(
      "refund_uncertain",
      "Stripe n'a pas répondu. Attends un instant, puis utilise « Synchroniser avec Stripe » : la demande sera reprise sans doublon.",
      502,
    );
  }
}

/**
 * Relit Stripe, puis termine les demandes que Stripe n'a jamais reçues (coupure
 * réseau, page fermée trop tôt).
 */
export async function resumeRefunds(orderId: string): Promise<void> {
  await syncRefunds(orderId, "admin");
  const base = await db();
  const open = await base.query(
    `SELECT r.id, r.amount_cents, p.stripe_payment_intent_id FROM refunds r
     JOIN payments p ON p.order_id = r.order_id
     WHERE r.order_id = $1 AND r.status = 'requested'`,
    [orderId],
  );
  for (const r of open) {
    await sendRefund(orderId, r.id, {
      amount: r.amount_cents,
      paymentIntent: r.stripe_payment_intent_id,
    });
  }
  if (open.length > 0) await syncRefunds(orderId, "admin");
}

/**
 * Aligne les remboursements d'une commande sur Stripe, seule source de vérité.
 * Appelé après un remboursement admin, par les webhooks, et à la demande.
 */
export async function syncRefunds(orderId: string, actor: "admin" | "stripe"): Promise<void> {
  const base = await db();
  const [payment] = await base.query("SELECT * FROM payments WHERE order_id = $1", [orderId]);
  if (!payment) return;
  const remote: Stripe.Refund[] = [];
  for await (const r of stripe().refunds.list({
    payment_intent: payment.stripe_payment_intent_id,
    limit: 100,
  })) {
    remote.push(r);
  }

  await base.tx(async (tx) => {
    await tx.query("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    const accepted: Row[] = [];
    for (const r of remote) {
      const status =
        r.status === "succeeded"
          ? "succeeded"
          : r.status === "failed" || r.status === "canceled"
            ? "failed"
            : "pending";
      const localId = z.uuid().safeParse(r.metadata?.refund_id).data ?? null;
      let [row] = await tx.query(
        `UPDATE refunds SET status = $3, stripe_refund_id = $1, amount_cents = $4
         WHERE order_id = $5 AND (stripe_refund_id = $1 OR id = $2::uuid) RETURNING *`,
        [r.id, localId, status, r.amount, orderId],
      );
      if (!row) {
        // Remboursement fait directement dans le tableau de bord Stripe.
        [row] = await tx.query(
          `INSERT INTO refunds (order_id, stripe_refund_id, amount_cents, status, reason)
           VALUES ($1,$2,$3,$4,'Effectué depuis Stripe') RETURNING *`,
          [orderId, r.id, r.amount, status],
        );
        await audit(tx, actor, "remboursement.importe", { stripe: r.id, montant: r.amount }, orderId);
      }
      if (status !== "failed") accepted.push(row);
    }
    await recomputeOrder(tx, orderId);
    // Un seul e-mail par remboursement, même si cette synchronisation est rejouée.
    const [order, settings] = [await getOrder(tx, orderId), await readSettings(tx)];
    if (order?.email && settings) {
      for (const refund of accepted) await queueRefundEmail(tx, order, refund, settings);
    }
  });
  refreshStorefront();
  await deliverEmails(orderId);
}
