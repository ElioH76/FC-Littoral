import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { AdminPage, Pill } from "@/components/admin/boutique/AdminPage";
import { ChangeItemForm, ContactForm, type SwapOption } from "@/components/admin/boutique/OrderChanges";
import { ActionButton, DeleteOrderForm, RefundForm, StatusForm } from "@/components/admin/boutique/OrderActions";
import { ACTOR_LABELS, AUDIT_LABELS, PAYMENT_TONES } from "@/components/admin/boutique/status";
import { readProducts } from "@/lib/store/catalog";
import { db } from "@/lib/store/db";
import { formatCents, formatDateTime, formatShort, printLabel } from "@/lib/store/format";
import { getOrder } from "@/lib/store/orders";
import { DELIVERY_MODE_LABELS, ONE_SIZE, PAYMENT_LABELS } from "@/lib/store/types";

export const metadata: Metadata = {
  title: "Précommandes : détail d'une commande",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const REFUND_STATUS: Record<string, string> = {
  requested: "Demandé, sans réponse de Stripe",
  pending: "En cours",
  succeeded: "Effectué",
  failed: "Échoué",
};
const EMAIL_KIND: Record<string, string> = {
  confirmation: "Confirmation client",
  etape_production: "En cours de production",
  etape_expedition: "Commande expédiée",
  etape_retrait: "À récupérer au stade",
  remboursement: "Remboursement",
  modification: "Commande modifiée",
  notification_admin: "Notification admin",
  retractation: "Accusé de rétractation",
  retractation_admin: "Alerte de rétractation",
};
const EMAIL_STATUS: Record<string, string> = {
  queued: "En attente d'envoi",
  sending: "Envoi en cours",
  sent: "Envoyé",
  simulated: "Simulé (envoi non configuré)",
  failed: "Échec",
};

export default function OrderPage({ params }: { params: { id: string } }) {
  return (
    <AdminPage title="Détail de la commande">
      {async () => {
        if (!z.uuid().safeParse(params.id).success) notFound();
        const base = await db();
        const order = await getOrder(base, params.id);
        if (!order) notFound();
        const [refunds, emails, log, [payment], [commission]] = [
          await base.query("SELECT * FROM refunds WHERE order_id = $1 ORDER BY created_at", [order.id]),
          await base.query("SELECT * FROM emails WHERE order_id = $1 ORDER BY created_at DESC, kind", [order.id]),
          await base.query("SELECT * FROM audit_log WHERE order_id = $1 ORDER BY id DESC", [order.id]),
          await base.query("SELECT * FROM payments WHERE order_id = $1", [order.id]),
          await base.query(
            "SELECT COALESCE(SUM(amount_cents), 0)::int AS n FROM club_commissions WHERE order_id = $1",
            [order.id],
          ),
        ];
        const itemsRefunded = order.items.reduce((n, i) => n + i.refundedQuantity * i.unitPriceCents, 0);
        const unassigned = Math.max(0, order.refundedCents - itemsRefunded);
        const canRefund =
          (order.paymentStatus === "paid" || order.paymentStatus === "partially_refunded") &&
          order.refundedCents < order.totalCents;

        const canDelete =
          order.paymentStatus === "refunded" &&
          refunds.every((r) => r.status === "succeeded" || r.status === "failed");

        const canEdit =
          (order.paymentStatus === "paid" || order.paymentStatus === "partially_refunded") &&
          order.deliveryStatus === "en_attente" &&
          order.email !== "";
        const products = canEdit ? await readProducts(base) : [];
        const productOf = canEdit
          ? new Map(
              (await base.query("SELECT id, product_id FROM order_items WHERE order_id = $1", [order.id])).map(
                (r) => [r.id as string, r.product_id as string],
              ),
            )
          : new Map<string, string>();
        const swaps = (priceCents: number, own: string): SwapOption[] =>
          products
            .filter((p) => p.id === own || (p.active && p.priceCents === priceCents))
            .map((p) => ({
              id: p.id,
              name: p.name,
              sizes: p.sizes.map((s) => s.label),
              personalization: p.personalization,
            }));

        return (
          <div className="space-y-10">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link href="/admin/boutique/commandes" className="text-sm font-semibold text-bone-dim underline underline-offset-4">
                Toutes les commandes
              </Link>
              <span className="font-display text-3xl text-gold-bright">{order.number}</span>
              <Pill tone={PAYMENT_TONES[order.paymentStatus]}>{PAYMENT_LABELS[order.paymentStatus]}</Pill>
              <span className="text-sm text-bone-dim">Créée le {formatDateTime(order.createdAt)}</span>
            </div>

            <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr]">
              <div className="min-w-0 space-y-10">
                <Block title="Articles">
                  <ul className="divide-y divide-white/10 border-y border-white/10">
                    {order.items.map((i) => (
                      <li key={i.id} className="py-3 text-sm">
                        <div className="flex justify-between gap-4">
                        <span>
                          <span className="font-bold text-bone">{i.quantity} × {i.name}</span>
                          <span className="block text-bone-dim">
                            {i.reference}, {i.size === ONE_SIZE ? "taille unique" : `taille ${i.size}`}
                            {printLabel(i) && `, flocage ${printLabel(i)}`}
                          </span>
                          {i.refundedQuantity > 0 && (
                            <span className="text-gold-bright">{i.refundedQuantity} remboursé(s)</span>
                          )}
                        </span>
                        <span className="text-right">
                          <span className="block text-bone">{formatCents(i.unitPriceCents * i.quantity)}</span>
                          <span className="text-bone-dim">commission {formatCents(i.commissionCents)} / article</span>
                        </span>
                        </div>
                        {canEdit && i.quantity > i.refundedQuantity && (
                          <ChangeItemForm
                            key={JSON.stringify(i)}
                            orderId={order.id}
                            item={i}
                            productId={productOf.get(i.id)!}
                            options={swaps(i.unitPriceCents, productOf.get(i.id)!)}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  {canEdit && (
                    <p className="mt-3 text-sm text-bone-dim">
                      {order.prepStatus !== "a_preparer" &&
                        "Préparation déjà commencée : préviens le fournisseur de tout changement. "}
                      Pour retirer un article, rembourse-le ci-dessous. Pour en ajouter un, le client
                      passe une nouvelle commande.
                    </p>
                  )}
                  <dl className="mt-4 space-y-1.5 text-sm">
                    <Line label={DELIVERY_MODE_LABELS[order.deliveryMode]} value={formatCents(order.shippingCents)} />
                    <Line label="Total" value={formatCents(order.totalCents)} strong />
                    {order.refundedCents > 0 && <Line label="Remboursé" value={`−${formatCents(order.refundedCents)}`} />}
                    {order.paidAt && <Line label="Commission du club" value={formatCents(commission.n)} />}
                  </dl>
                </Block>

                {order.paidAt && (
                  <Block title="Suivi">
                    <StatusForm key={`${order.prepStatus}-${order.deliveryStatus}`} order={order} />
                  </Block>
                )}

                {order.paidAt && (
                  <Block title="Remboursements">
                    {refunds.length > 0 && (
                      <ul className="mb-4 divide-y divide-white/10 border-y border-white/10 text-sm">
                        {refunds.map((r) => (
                          <li key={r.id} className="flex justify-between gap-4 py-2.5">
                            <span className="text-bone">
                              {formatShort(new Date(r.created_at).toISOString())}
                              {r.reason && <span className="block text-bone-dim">{r.reason}</span>}
                            </span>
                            <span className="text-right text-bone">
                              {formatCents(r.amount_cents)}
                              <span className="block text-bone-dim">{REFUND_STATUS[r.status]}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {unassigned > 0 && order.paymentStatus === "partially_refunded" && (
                      <p className="mb-4 border-l-4 border-gold bg-ink-800 px-4 py-3 text-sm text-bone">
                        {formatCents(unassigned)} remboursés sans article associé : la commission du
                        club n&apos;est pas réduite pour cette part.
                      </p>
                    )}
                    <div className="space-y-4">
                      {canRefund && <RefundForm key={order.refundedCents} order={order} />}
                      <ActionButton action="sync-refunds" id={order.id} label="Synchroniser avec Stripe" />
                    </div>
                  </Block>
                )}
              </div>

              <div className="min-w-0 space-y-10">
                <Block title="Client">
                  <address className="space-y-1 text-sm not-italic text-bone">
                    <p className="font-bold">{order.firstName} {order.lastName}</p>
                    {order.email && <p><a className="underline underline-offset-4" href={`mailto:${order.email}`}>{order.email}</a></p>}
                    {order.phone && <p><a className="underline underline-offset-4" href={`tel:${order.phone.replace(/[^\d+]/g, "")}`}>{order.phone}</a></p>}
                    {order.address && (
                      <p className="pt-2 text-bone-dim">
                        {order.address.line1}<br />
                        {order.address.line2 && <>{order.address.line2}<br /></>}
                        {order.address.postalCode} {order.address.city}
                      </p>
                    )}
                  </address>
                  {order.email && (
                    <div className="mt-4 space-y-3">
                      {canEdit && <ContactForm order={order} />}
                      <ActionButton
                        action="anonymize"
                        id={order.id}
                        label="Effacer les données client"
                        confirmText="Effacer définitivement le nom, l'e-mail, le téléphone et l'adresse de cette commande ? Les montants sont conservés."
                      />
                    </div>
                  )}
                </Block>

                {payment && (
                  <Block title="Paiement">
                    <dl className="space-y-1.5 text-sm">
                      <Line label="Encaissé" value={formatCents(payment.amount_cents)} />
                      <Line label="Confirmé le" value={formatShort(order.paidAt!)} />
                    </dl>
                    <p className="mt-2 break-all text-xs text-bone-dim">{payment.stripe_payment_intent_id}</p>
                  </Block>
                )}

                {emails.length > 0 && (
                  <Block title="E-mails">
                    <ul className="mb-4 space-y-3 text-sm">
                      {emails.map((m) => (
                        <li key={m.id} className="border border-white/10 p-3">
                          <p className="font-bold text-bone">{EMAIL_KIND[m.kind.split(":")[0]] ?? m.kind}</p>
                          <p className="text-bone-dim">{m.recipient}<br />{EMAIL_STATUS[m.status]}</p>
                          {m.error && <p className="mt-1 text-red-200">{m.error}</p>}
                          <details className="mt-2">
                            <summary className="cursor-pointer text-gold-bright">Voir le message</summary>
                            {/* sandbox vide : le HTML du message ne peut rien exécuter. */}
                            <iframe title={m.subject} srcDoc={m.html} sandbox="" className="mt-2 h-96 w-full bg-ink" />
                          </details>
                        </li>
                      ))}
                    </ul>
                    {emails.some((m) => m.status !== "sent") && (
                      <ActionButton action="resend-emails" id={order.id} label="Envoyer à nouveau" />
                    )}
                  </Block>
                )}

                <Block title="Historique">
                  <ul className="space-y-2.5 text-sm">
                    {log.map((l) => (
                      <li key={l.id}>
                        <span className="block text-bone">{AUDIT_LABELS[l.action] ?? l.action}</span>
                        {typeof l.detail?.resume === "string" && (
                          <span className="block text-bone-dim">{l.detail.resume}</span>
                        )}
                        <span className="text-bone-dim">
                          {formatShort(new Date(l.created_at).toISOString())}, {ACTOR_LABELS[l.actor] ?? l.actor}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Block>

                {canDelete && (
                  <Block title="Suppression">
                    <DeleteOrderForm id={order.id} number={order.number} />
                  </Block>
                )}
              </div>
            </div>
          </div>
        );
      }}
    </AdminPage>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-extrabold text-bone">{title}</h2>
      {children}
    </section>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-bone-dim">{label}</dt>
      <dd className={strong ? "font-bold text-gold-bright" : "text-bone"}>{value}</dd>
    </div>
  );
}
