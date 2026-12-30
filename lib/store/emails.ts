import "server-only";

import { randomUUID } from "node:crypto";

import { SITE_URL } from "@/lib/seo";
import { db, type Queryable, type Row } from "@/lib/store/db";
import { DELIVERY_LATER, PICKUP_LATER, formatCents, formatDateTime, printLabel } from "@/lib/store/format";
import { STORE_MODE } from "@/lib/store/stripe";
import {
  DELIVERY_MODE_LABELS,
  type Stage,
  type StoreOrder,
  type StoreSettings,
} from "@/lib/store/types";

/**
 * E-mails de la boutique.
 *
 * Chaque message est d'abord enregistré en base, dans la même transaction que le
 * paiement (clé unique commande + type : jamais deux confirmations), puis envoyé
 * par Resend. Sans `RESEND_API_KEY`, il est marqué « simulé » et reste
 * consultable dans l'admin.
 */

/** Impossible de confondre un message de test avec une vraie commande. */
const TAG = STORE_MODE === "test" ? "[TEST] " : "";
const TEST_NOTICE =
  STORE_MODE === "test"
    ? `<p style="padding:10px 12px;border:1px solid #C9A227;color:#EAC451;font-size:13px">Commande de test : aucun paiement réel n'a été effectué.</p>`
    : "";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function layout(title: string, body: string, settings: StoreSettings): string {
  const { legal } = settings;
  const contact = settings.contactEmail || legal.email;
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#070A07;font-family:Arial,sans-serif;color:#F4F2EA">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
<div style="height:6px;background:#C9A227;border-right:180px solid #16923F"></div>
<p style="margin:24px 0 4px;color:#EAC451;font-size:12px;letter-spacing:2px;text-transform:uppercase">${esc(settings.name)} × ${esc(legal.sellerName)}</p>
<h1 style="margin:0 0 20px;font-size:24px;text-transform:uppercase">${esc(title)}</h1>
${TEST_NOTICE}
${body}
<p style="margin-top:32px;border-top:1px solid #2a332a;padding-top:16px;color:#B9BBB3;font-size:12px">Vendeur : ${esc(legal.sellerName)}${contact ? ` · ${esc(contact)}` : ""}</p>
</div></body></html>`;
}

function orderTable(order: StoreOrder): string {
  const rows = order.items
    .filter((i) => i.quantity > i.refundedQuantity)
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #2a332a">${esc(i.name)}<br><span style="color:#B9BBB3;font-size:13px">${esc(i.size)}${printLabel(i) && ` · flocage ${esc(printLabel(i))}`} · × ${i.quantity - i.refundedQuantity}</span></td><td style="padding:8px 0;border-bottom:1px solid #2a332a;text-align:right;white-space:nowrap">${formatCents(i.unitPriceCents * (i.quantity - i.refundedQuantity))}</td></tr>`,
    )
    .join("");
  const shipping =
    order.deliveryMode === "shipping"
      ? `<tr><td style="padding:8px 0">Livraison</td><td style="text-align:right">${formatCents(order.shippingCents)}</td></tr>`
      : "";
  // Remboursé hors article (geste commercial, livraison) : une ligne à part.
  const other =
    order.refundedCents - order.items.reduce((n, i) => n + i.refundedQuantity * i.unitPriceCents, 0);
  const refunded =
    other > 0
      ? `<tr><td style="padding:8px 0">Déjà remboursé</td><td style="text-align:right">−${formatCents(other)}</td></tr>`
      : "";
  return `<table style="width:100%;border-collapse:collapse;color:#F4F2EA;font-size:15px">${rows}${shipping}${refunded}<tr><td style="padding:12px 0;font-weight:bold">Total</td><td style="text-align:right;font-weight:bold;color:#EAC451">${formatCents(order.totalCents - order.refundedCents)}</td></tr></table>`;
}

function deliveryText(order: StoreOrder, settings: StoreSettings): string {
  const parts = [`<b>${DELIVERY_MODE_LABELS[order.deliveryMode]}</b>`];
  if (order.address) {
    const a = order.address;
    parts.push([a.line1, a.line2, `${a.postalCode} ${a.city}`].filter(Boolean).map(esc).join("<br>"));
  } else if (settings.pickupDetails) {
    parts.push(esc(settings.pickupDetails));
  }
  if (settings.deliveryEstimate) parts.push(esc(settings.deliveryEstimate));
  return `<p style="line-height:1.5">${parts.join("<br>")}</p>`;
}

async function queue(
  q: Queryable,
  orderId: string,
  kind: string,
  recipient: string,
  subject: string,
  html: string,
) {
  await q.query(
    `INSERT INTO emails (order_id, kind, recipient, subject, html) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (order_id, kind) DO NOTHING`,
    [orderId, kind, recipient, subject, html],
  );
}

/** Rappel du minimum de vente, tant qu'il conditionne la commande. */
function minimumText(settings: StoreSettings): string {
  if (settings.minimumQuantity === 0) return "";
  return `<p style="line-height:1.5;color:#B9BBB3">Les maillots sont fabriqués si au moins ${settings.minimumQuantity} sont commandés${settings.closesAt ? ` avant le ${formatDateTime(settings.closesAt)}` : ""}. Sinon, votre commande est annulée et intégralement remboursée.</p>`;
}

/** Adresse du site dans les e-mails : le site de dev renvoie vers lui-même. */
function site(): string {
  const { VERCEL_ENV, VERCEL_BRANCH_URL } = process.env;
  return VERCEL_ENV === "preview" && VERCEL_BRANCH_URL ? `https://${VERCEL_BRANCH_URL}` : SITE_URL;
}

/** Retrait et délai pas encore connus : annoncer comment le client sera prévenu. */
function laterText(order: StoreOrder, settings: StoreSettings): string {
  const parts = [
    order.deliveryMode === "pickup" && !settings.pickupDetails && PICKUP_LATER,
    !settings.deliveryEstimate && DELIVERY_LATER,
  ].filter(Boolean);
  return parts.length ? `<p style="line-height:1.5">${parts.join(" ")}</p>` : "";
}

/** Droit de rétractation, rappelé sur un support que le client peut garder. */
function withdrawalText(order: StoreOrder): string {
  const all = order.items.every((i) => i.printName || i.printNumber);
  const right = all
    ? "Vos articles sont personnalisés : ils ne sont ni repris ni échangés, sauf erreur de notre part ou défaut."
    : `Pour les articles sans flocage, vous pouvez changer d'avis jusqu'à 14 jours après réception : <a href="${site()}/boutique/retractation" style="color:#EAC451">renoncer au contrat ici</a>.`;
  return `<p style="line-height:1.5;color:#B9BBB3">${right} Tous les articles restent couverts par les garanties légales. Détails dans les <a href="${site()}/boutique/cgv" style="color:#EAC451">conditions générales de vente</a>.</p>`;
}

/** Rétractation en ligne : accusé de réception daté, et alerte au vendeur. */
export async function queueWithdrawalEmails(
  q: Queryable,
  order: StoreOrder,
  w: { name: string; email: string; items: string; declaredAt: string },
  settings: StoreSettings,
) {
  const content = `<p style="line-height:1.5">Nom : <b>${esc(w.name)}</b><br>Commande : <b>${esc(order.number)}</b><br>E-mail : ${esc(w.email)}<br>Articles concernés : ${esc(w.items || "tous les articles sans flocage")}<br>Déclaration reçue le <b>${formatDateTime(w.declaredAt)}</b> (heure de Paris)</p>`;
  await queue(
    q,
    order.id,
    "retractation",
    order.email,
    `${TAG}Commande ${order.number} : rétractation enregistrée`,
    layout(
      "Accusé de réception de votre rétractation",
      `<p style="line-height:1.5">Bonjour ${esc(order.firstName)}, nous avons bien reçu votre déclaration de rétractation :</p>${content}<p style="line-height:1.5">Le vendeur vous écrira pour le retour et le remboursement. Les articles personnalisés ne sont pas concernés.</p>`,
      settings,
    ),
  );
  const seller = settings.notificationEmail || settings.contactEmail || settings.legal.email;
  if (seller) {
    await queue(
      q,
      order.id,
      "retractation_admin",
      seller,
      `${TAG}Rétractation demandée : commande ${order.number}`,
      layout(
        `Rétractation : commande ${order.number}`,
        `${content}${orderTable(order)}<p style="line-height:1.5">À faire sous 14 jours : rembourser depuis la fiche de la commande. Le remboursement peut attendre le retour de l'article s'il a déjà été remis.</p>`,
        settings,
      ),
    );
  }
}

/** Motif enregistré quand le minimum de vente n'est pas atteint. */
export const NOT_ENOUGH_SALES = "Pas assez de ventes";

/** Remboursement accepté par Stripe : un message par remboursement. */
export async function queueRefundEmail(
  q: Queryable,
  order: StoreOrder,
  refund: Row,
  settings: StoreSettings,
) {
  const amount = formatCents(refund.amount_cents);
  const cancelled = Boolean(refund.campaign);
  const why = cancelled
    ? `Votre commande ${esc(order.number)} est annulée : ${
        refund.reason === NOT_ENOUGH_SALES
          ? "il n'y a pas eu assez de ventes pour lancer la fabrication des maillots"
          : "la fabrication des maillots n'a pas pu être lancée"
      }. Nous en sommes désolés.`
    : order.paymentStatus === "refunded"
      ? `Votre commande ${esc(order.number)} est intégralement remboursée.`
      : `Une partie de votre commande ${esc(order.number)} est remboursée. Le reste de la commande est maintenu.`;
  await queue(
    q,
    order.id,
    `remboursement:${refund.id}`,
    order.email,
    cancelled
      ? `${TAG}Commande ${order.number} annulée : remboursement de ${amount}`
      : `${TAG}Commande ${order.number} : remboursement de ${amount}`,
    layout(
      cancelled ? "Commande annulée et remboursée" : `Remboursement de ${amount}`,
      `<p>Bonjour ${esc(order.firstName)},</p><p style="line-height:1.5">${why}</p><p style="line-height:1.5"><b>${amount}</b> sont renvoyés sur la carte utilisée pour payer. Selon votre banque, le délai est de quelques jours.</p>`,
      settings,
    ),
  );
}

/** Commande corrigée par l'administrateur : nouveau récapitulatif. */
export async function queueChangeEmail(q: Queryable, order: StoreOrder, settings: StoreSettings) {
  await queue(
    q,
    order.id,
    `modification:${randomUUID()}`,
    order.email,
    `${TAG}Commande ${order.number} modifiée`,
    layout(
      `Commande ${order.number} modifiée`,
      `<p>Bonjour ${esc(order.firstName)}, votre commande a été modifiée. Voici le nouveau récapitulatif : si quelque chose ne va pas, prévenez-nous vite.</p>${orderTable(order)}${deliveryText(order, settings)}`,
      settings,
    ),
  );
}

/** Prépare la confirmation client et la notification administrateur. */
export async function queueOrderEmails(q: Queryable, order: StoreOrder, settings: StoreSettings) {
  await queue(
    q,
    order.id,
    "confirmation",
    order.email,
    `${TAG}Paiement accepté : commande ${order.number} validée`,
    layout(
      "Paiement accepté, commande validée",
      `<p style="line-height:1.5">Bonjour ${esc(order.firstName)}, merci ! Votre paiement est accepté et votre commande <b>${esc(order.number)}</b> est validée. Nous vous écrirons à chaque étape.</p>${orderTable(order)}${deliveryText(order, settings)}${minimumText(settings)}${laterText(order, settings)}${withdrawalText(order)}`,
      settings,
    ),
  );
  if (settings.notificationEmail) {
    await queue(
      q,
      order.id,
      "notification_admin",
      settings.notificationEmail,
      `${TAG}Nouvelle commande ${order.number} : ${formatCents(order.totalCents)}`,
      layout(
        `Nouvelle commande ${order.number}`,
        `<p>${esc(order.firstName)} ${esc(order.lastName)}<br>${esc(order.email)} · ${esc(order.phone)}<br>Payée le ${formatDateTime(order.paidAt ?? order.createdAt)}</p>${orderTable(order)}${deliveryText(order, settings)}`,
        settings,
      ),
    );
  }
}

/** Textes de chaque étape : objet, titre, message. */
function stageText(order: StoreOrder, stage: Stage): { subject: string; title: string; body: string } {
  const n = order.number;
  const ref = `Votre commande <b>${esc(n)}</b>`;
  if (stage === "production") {
    return {
      subject: `Commande ${n} : en cours de production`,
      title: "Commande en cours de production",
      body: `${ref} est partie en fabrication. Nous vous préviendrons dès qu'elle sera expédiée.`,
    };
  }
  if (stage === "retrait") {
    return {
      subject: `Commande ${n} : à récupérer au stade`,
      title: "Votre commande est arrivée",
      body: `${ref} est arrivée : vous pouvez la récupérer au stade. Pensez à donner votre numéro de commande.`,
    };
  }
  return {
    subject: `Commande ${n} expédiée`,
    title: "Commande expédiée",
    body:
      order.deliveryMode === "shipping"
        ? `${ref} est expédiée. Elle est en route vers l'adresse ci-dessous.`
        : `${ref} est expédiée et en route vers le club. Attendez notre prochain message pour venir la récupérer au stade.`,
  };
}

/** Étape franchie : un seul message par commande et par étape. */
export async function queueStageEmail(
  q: Queryable,
  order: StoreOrder,
  stage: Stage,
  settings: StoreSettings,
) {
  const { subject, title, body } = stageText(order, stage);
  await queue(
    q,
    order.id,
    `etape_${stage}`,
    order.email,
    `${TAG}${subject}`,
    layout(
      title,
      `<p style="line-height:1.5">Bonjour ${esc(order.firstName)},</p><p style="line-height:1.5">${body}</p>${orderTable(order)}${deliveryText(order, settings)}`,
      settings,
    ),
  );
}

/** Messages en attente ou en échec, toutes commandes confondues. */
export async function countUnsent(q: Queryable): Promise<number> {
  const [row] = await q.query(
    "SELECT COUNT(*)::int AS n FROM emails WHERE status IN ('queued','failed')",
  );
  return row.n;
}

export interface DeliveryReport {
  sent: number;
  simulated: number;
  failed: number;
  remaining: number;
  /** Dernière erreur du service d'envoi, pour l'admin. */
  error: string | null;
}

/** Une fonction Vercel gratuite est limitée en durée : on avance par lots courts. */
const BUDGET_MS = 12_000;
/** Pause entre deux envois groupés, pour respecter la limite du service. */
const PACE_MS = 300;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Envoi groupé : chaque message est réservé juste avant de partir. */
export async function deliverQueued(retry: boolean): Promise<DeliveryReport> {
  const started = Date.now();
  const base = await db();
  if (retry) await base.query("UPDATE emails SET status = 'queued' WHERE status = 'failed'");
  const report: DeliveryReport = { sent: 0, simulated: 0, failed: 0, remaining: 0, error: null };
  while (Date.now() - started < BUDGET_MS) {
    const [mail] = await base.query(
      `UPDATE emails SET status = 'sending', attempted_at = now() WHERE id = (
         SELECT id FROM emails WHERE status = 'queued'
           OR (status = 'sending' AND attempted_at < now() - interval '5 minutes')
         ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,
    );
    if (!mail) break;
    const { status, error } = await sendOne(base, mail);
    report[status]++;
    if (error) report.error = error;
    if (status !== "simulated") await pause(PACE_MS);
  }
  const [row] = await base.query("SELECT COUNT(*)::int AS n FROM emails WHERE status = 'queued'");
  report.remaining = row.n;
  return report;
}

async function sendOne(q: Queryable, mail: Row) {
  const result = await send(mail.id, mail.recipient, mail.subject, mail.html);
  await q.query(
    `UPDATE emails SET status = $2, error = $3,
       sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE NULL END WHERE id = $1`,
    [mail.id, result.status, result.error],
  );
  return result;
}

/** Envoie les messages en attente d'une commande. Ne lève jamais d'erreur. */
export async function deliverEmails(orderId: string, retry = false): Promise<void> {
  try {
    const base = await db();
    // Réservation atomique : deux webhooks simultanés n'envoient pas deux fois.
    // Un envoi interrompu depuis plus de 5 minutes est repris.
    const pending = await base.query(
      `UPDATE emails SET status = 'sending', attempted_at = now()
       WHERE order_id = $1 AND (status = ANY($2::text[])
         OR (status = 'sending' AND attempted_at < now() - interval '5 minutes'))
       RETURNING *`,
      [orderId, retry ? ["queued", "failed", "simulated"] : ["queued"]],
    );
    for (const mail of pending) await sendOne(base, mail);
  } catch (e) {
    console.error("[boutique] envoi des e-mails impossible:", e);
  }
}

async function send(
  id: string,
  to: string,
  subject: string,
  html: string,
): Promise<{ status: "sent" | "simulated" | "failed"; error: string | null }> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.STORE_EMAIL_FROM;
  if (!key || !from) return { status: "simulated", error: null };
  try {
    const res = await fetch(`${resendApi()}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": id,
      },
      body: JSON.stringify({ from, to: [to], subject, html }),
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) return { status: "sent", error: null };
    return { status: "failed", error: `Resend ${res.status} : ${(await res.text()).slice(0, 200)}` };
  } catch (e) {
    return { status: "failed", error: e instanceof Error ? e.message : String(e) };
  }
}

/** Tests automatisés : faux service d'envoi, jamais utilisé en production. */
function resendApi(): string {
  const mock = process.env.NODE_ENV !== "production" && process.env.RESEND_MOCK_URL;
  return mock || "https://api.resend.com";
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.STORE_EMAIL_FROM);
}
