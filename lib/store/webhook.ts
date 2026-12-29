import "server-only";

import type Stripe from "stripe";
import { z } from "zod";

import { readSettings, refreshStorefront } from "@/lib/store/catalog";
import { audit, db, type Queryable } from "@/lib/store/db";
import { deliverEmails, queueOrderEmails } from "@/lib/store/emails";
import { getOrder, recomputeOrder } from "@/lib/store/orders";
import { syncRefunds } from "@/lib/store/refunds";

/** Marque l'événement comme traité. `false` = déjà reçu, ne rien refaire. */
async function claim(tx: Queryable, event: Stripe.Event): Promise<boolean> {
  const rows = await tx.query(
    "INSERT INTO stripe_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING RETURNING id",
    [event.id, event.type],
  );
  return rows.length > 0;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === "string" ? v : (v?.id ?? null);

async function orderOfPayment(paymentIntent: string | null): Promise<string | null> {
  if (!paymentIntent) return null;
  const [row] = await (await db()).query(
    "SELECT order_id FROM payments WHERE stripe_payment_intent_id = $1",
    [paymentIntent],
  );
  return row?.order_id ?? null;
}

/**
 * Traite un événement Stripe dont la signature est déjà vérifiée. Une erreur
 * levée ici renvoie un code 500 : Stripe renverra l'événement plus tard.
 * Le compte Stripe de Lemnos peut servir à d'autres ventes : tout ce qui ne
 * vient pas de cette boutique est ignoré.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
      return onCompleted(event, event.data.object);
    case "checkout.session.expired":
      return onExpired(event, event.data.object);
    case "charge.refunded":
      return onRefund(event, idOf(event.data.object.payment_intent));
    case "refund.updated":
    case "refund.failed":
      return onRefund(event, idOf(event.data.object.payment_intent));
    case "charge.dispute.created":
    case "charge.dispute.closed":
      return onDispute(event, event.data.object);
  }
}

function orderIdOf(session: Stripe.Checkout.Session): string | null {
  if (session.metadata?.source !== "fc-littoral") return null;
  return z.uuid().safeParse(session.metadata.order_id).data ?? null;
}

/** Seul endroit du code où une commande devient « payée ». */
async function onCompleted(event: Stripe.Event, session: Stripe.Checkout.Session) {
  const orderId = orderIdOf(session);
  if (!orderId) return;
  const base = await db();
  const paid = await base.tx(async (tx) => {
    if (!(await claim(tx, event))) return false;
    const [order] = await tx.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (!order) {
      await audit(tx, "stripe", "anomalie.commande_inconnue", { session: session.id, orderId });
      return false;
    }
    const paymentIntent = idOf(session.payment_intent);
    if (order.paid_at) {
      const [known] = await tx.query(
        "SELECT 1 FROM payments WHERE order_id = $1 AND stripe_payment_intent_id = $2",
        [orderId, paymentIntent],
      );
      if (!known) {
        await audit(tx, "stripe", "anomalie.double_paiement", { paymentIntent }, orderId);
      }
      return false;
    }
    if (
      session.payment_status !== "paid" ||
      session.amount_total !== order.total_cents ||
      session.currency !== "eur" ||
      !paymentIntent
    ) {
      await audit(
        tx,
        "stripe",
        "anomalie.paiement_incoherent",
        {
          statut: session.payment_status,
          recu: session.amount_total,
          attendu: order.total_cents,
          devise: session.currency,
        },
        orderId,
      );
      return false;
    }
    await tx.query(
      `INSERT INTO payments (order_id, stripe_payment_intent_id, amount_cents, currency)
       VALUES ($1,$2,$3,$4)`,
      [orderId, paymentIntent, session.amount_total, session.currency],
    );
    await tx.query(
      "UPDATE orders SET payment_status = 'paid', paid_at = now(), stripe_session_id = $2 WHERE id = $1",
      [orderId, session.id],
    );
    await recomputeOrder(tx, orderId);
    await audit(tx, "stripe", "paiement.confirme", { montant: session.amount_total }, orderId);
    const [fresh, settings] = [await getOrder(tx, orderId), await readSettings(tx)];
    if (fresh && settings) await queueOrderEmails(tx, fresh, settings);
    return true;
  });
  if (paid) refreshStorefront();
  // Aussi lors d'un renvoi : rattrape un e-mail resté en file après une coupure.
  await deliverEmails(orderId);
}

async function onExpired(event: Stripe.Event, session: Stripe.Checkout.Session) {
  const orderId = orderIdOf(session);
  if (!orderId) return;
  await (await db()).tx(async (tx) => {
    if (!(await claim(tx, event))) return;
    const [row] = await tx.query(
      `UPDATE orders SET payment_status = 'expired'
       WHERE id = $1 AND payment_status = 'pending' AND stripe_session_id = $2 RETURNING id`,
      [orderId, session.id],
    );
    if (row) await audit(tx, "stripe", "paiement.expire", {}, orderId);
  });
  refreshStorefront();
}

async function onRefund(event: Stripe.Event, paymentIntent: string | null) {
  const orderId = await orderOfPayment(paymentIntent);
  if (!orderId) return;
  await syncRefunds(orderId, "stripe"); // rejouable : relit tout chez Stripe
  await (await db()).tx(async (tx) => {
    if (await claim(tx, event)) await audit(tx, "stripe", event.type, {}, orderId);
  });
}

async function onDispute(event: Stripe.Event, dispute: Stripe.Dispute) {
  const orderId = await orderOfPayment(idOf(dispute.payment_intent));
  if (!orderId) return;
  await (await db()).tx(async (tx) => {
    if (!(await claim(tx, event))) return;
    // « warning_closed » = simple demande d'information, sans perte d'argent.
    const closed = dispute.status === "won" || dispute.status === "warning_closed";
    const status = closed ? "won" : dispute.status === "lost" ? "lost" : "open";
    // L'ouverture peut arriver après la clôture : elle n'écrase pas une décision.
    await tx.query(
      `UPDATE orders SET dispute_status = $2
       WHERE id = $1 AND ($2 <> 'open' OR dispute_status IS NULL OR dispute_status = 'open')`,
      [orderId, status],
    );
    await recomputeOrder(tx, orderId);
    await audit(tx, "stripe", event.type, { statut: dispute.status, motif: dispute.reason }, orderId);
  });
  refreshStorefront();
}
