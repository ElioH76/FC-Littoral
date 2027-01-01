import type { Metadata } from "next";
import Link from "next/link";

import { AdminPage, Metric, Metrics, Pill } from "@/components/admin/boutique/AdminPage";
import { CancelCampaign } from "@/components/admin/boutique/CampaignPanel";
import { StagePanel, UnsentEmails } from "@/components/admin/boutique/StagePanel";
import { StateControl } from "@/components/admin/boutique/client";
import { ACTOR_LABELS, AUDIT_LABELS } from "@/components/admin/boutique/status";
import { MinimumBar } from "@/components/boutique/precommande/MinimumBar";
import { shirtSizes } from "@/data/tailles";
import { getRefundable } from "@/lib/store/campaign";
import { countShirts, readProducts } from "@/lib/store/catalog";
import { db } from "@/lib/store/db";
import { countUnsent, emailConfigured } from "@/lib/store/emails";
import { formatCents, formatDateTime, formatShort, saleState, type SalePhase } from "@/lib/store/format";
import { getStats } from "@/lib/store/reports";
import { countStages } from "@/lib/store/stages";
import { IS_PUBLIC_SITE, STORE_MODE, stripeStatus } from "@/lib/store/stripe";
import type { AdminProduct, StoreSettings } from "@/lib/store/types";

export const metadata: Metadata = {
  title: "Précommandes : tableau de bord",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function DashboardPage() {
  return (
    <AdminPage title="Tableau de bord">
      {async (settings) => {
        const base = await db();
        const [stats, products, shirts, refundable, stages, unsent, log] = [
          await getStats(base),
          await readProducts(base),
          await countShirts(base),
          await getRefundable(base),
          await countStages(base),
          await countUnsent(base),
          await base.query(
            `SELECT a.*, o.number FROM audit_log a LEFT JOIN orders o ON o.id = a.order_id
             ORDER BY a.id DESC LIMIT 12`,
          ),
        ];
        const { phase, countdownTo } = saleState(settings);
        const todo = missingItems(settings, products);
        return (
          <div className="space-y-12">
            <p className="border-l-4 border-gold bg-ink-800 px-5 py-3.5 text-sm text-bone">
              {STORE_MODE === "live"
                ? "Paiements réels activés : chaque commande est encaissée sur le compte Stripe de Lemnos."
                : IS_PUBLIC_SITE
                  ? "Boutique en préparation : les visiteurs voient encore l'ancienne boutique. Elle s'affichera quand les paiements réels seront activés."
                  : "Mode test Stripe : ces chiffres viennent de commandes de test. Aucun argent réel n'est encaissé."}
            </p>

            <Metrics>
              <Metric label="Chiffre d'affaires encaissé" value={formatCents(stats.revenueCents)} strong />
              <Metric label="Commandes payées" value={String(stats.paidOrders)} />
              <Metric label="Articles vendus" value={String(stats.itemsSold)} />
              <Metric label="Panier moyen" value={formatCents(stats.averageCents)} />
              <Metric label="Commissions FC Littoral" value={formatCents(stats.commissionCents)} strong />
              <Metric label="Paiements en attente" value={String(stats.pendingOrders)} />
              <Metric label="Remboursements" value={String(stats.refundCount)} />
              <Metric label="Montant remboursé" value={formatCents(stats.refundedCents)} />
            </Metrics>

            <section aria-labelledby="etat">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h2 id="etat" className="text-lg font-extrabold text-bone">État de la boutique</h2>
                <Pill tone={phase === "open" ? "good" : phase === "upcoming" ? "wait" : "bad"}>
                  {phase === "open" ? "Ouverte" : phase === "upcoming" ? "Pas encore ouverte" : "Fermée"}
                </Pill>
              </div>
              <p className="mb-4 text-sm text-bone-dim">
                {settings.override === "open"
                  ? "Ouverture forcée : la date limite est ignorée jusqu'à ce que tu repasses sur « Suivre les dates »."
                  : settings.override === "closed"
                    ? "Fermeture forcée : les dates sont ignorées."
                    : countdownTo
                      ? `${phase === "open" ? "Ferme" : "Ouvre"} automatiquement le ${formatDateTime(countdownTo)}, heure de Paris.`
                      : phase === "closed" && settings.closesAt
                        ? `Fermée depuis le ${formatDateTime(settings.closesAt)}.`
                        : "Aucune date limite définie."}
              </p>
              <StateControl override={settings.override} />
            </section>

            <section aria-labelledby="minimum">
              <h2 id="minimum" className="mb-3 text-lg font-extrabold text-bone">Lancement de la fabrication</h2>
              {settings.minimumQuantity > 0 && (
                <div className="max-w-xl">
                  <MinimumBar sold={shirts} minimum={settings.minimumQuantity} />
                </div>
              )}
              <p className="mb-4 mt-3 max-w-2xl text-sm leading-relaxed text-bone-dim">
                {launchAdvice(phase, shirts, settings.minimumQuantity, refundable.count)}
              </p>
              {/* Reste monté une fois tout remboursé, pour afficher le bilan. */}
              {phase === "closed" && <CancelCampaign {...refundable} shortage={shirts < settings.minimumQuantity} />}
            </section>

            <section aria-labelledby="etapes">
              <h2 id="etapes" className="mb-3 text-lg font-extrabold text-bone">Suivi et e-mails aux clients</h2>
              <p className="mb-4 max-w-2xl text-sm leading-relaxed text-bone-dim">
                Chaque bouton fait avancer toutes les commandes concernées et prévient les clients par
                e-mail. Une commande peut aussi avancer seule, depuis sa fiche.
              </p>
              <StagePanel counts={stages} closed={phase === "closed"} missing={Math.max(0, settings.minimumQuantity - shirts)} />
              <UnsentEmails count={unsent} />
            </section>

            {todo.length > 0 && (
              <section aria-labelledby="todo">
                <h2 id="todo" className="mb-3 text-lg font-extrabold text-bone">
                  À compléter avant une ouverture réelle
                </h2>
                <ul className="divide-y divide-white/10 border-y border-white/10 text-sm">
                  {todo.map((t) => (
                    <li key={t.text} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
                      <span className="text-bone">{t.text}</span>
                      {t.href && (
                        <Link href={t.href} className="font-bold text-gold-bright underline underline-offset-4">
                          Compléter
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="journal">
              <h2 id="journal" className="mb-3 text-lg font-extrabold text-bone">Dernières opérations</h2>
              <ul className="divide-y divide-white/10 border-y border-white/10 text-sm">
                {log.map((l) => (
                  <li key={l.id} className="flex flex-wrap gap-x-4 gap-y-1 py-2.5">
                    <time className="w-32 shrink-0 tabular-nums text-bone-dim">
                      {formatShort(new Date(l.created_at).toISOString())}
                    </time>
                    <span className="text-bone">{AUDIT_LABELS[l.action] ?? l.action}</span>
                    {l.number && (
                      <Link
                        href={`/admin/boutique/commandes/${l.order_id}`}
                        className="text-gold-bright underline underline-offset-4"
                      >
                        {l.number}
                      </Link>
                    )}
                    {/^(commande\.supprimee|horsboutique\.)/.test(l.action) && <span className="text-bone-dim">{l.detail?.resume}</span>}
                    <span className="text-bone-dim">{ACTOR_LABELS[l.actor] ?? l.actor}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        );
      }}
    </AdminPage>
  );
}

/** Que faire selon l'état des ventes ? Rien n'est jamais remboursé tout seul. */
function launchAdvice(phase: SalePhase, shirts: number, minimum: number, refundable: number): string {
  if (phase !== "closed") {
    return "Tant que la boutique est ouverte, les commandes se remboursent une par une, depuis leur fiche. Le remboursement de toutes les commandes apparaît ici après la fermeture.";
  }
  if (refundable === 0) return "Aucune commande en cours à fabriquer ou à rembourser.";
  if (shirts < minimum) {
    return `Il manque ${minimum - shirts} maillot${minimum - shirts > 1 ? "s" : ""}. Tu peux prolonger la vente (Paramètres, date de fermeture) ou rembourser tout le monde.`;
  }
  return "Tu peux envoyer l'export fournisseur (onglet Commandes). Si la fabrication est finalement impossible, tu peux rembourser tout le monde.";
}

/** Tout ce qui manque pour vendre vraiment : signalé, jamais inventé. */
function missingItems(s: StoreSettings, products: AdminProduct[]): { text: string; href?: string }[] {
  const settings = "/admin/boutique/parametres";
  const todo: { text: string; href?: string }[] = [];
  const stripe = stripeStatus();
  const mode = STORE_MODE === "live" ? "réelle" : "de test";
  if (stripe === "missing") todo.push({ text: `Clé Stripe ${mode} absente (STRIPE_SECRET_KEY) : aucun paiement possible.` });
  if (stripe === "wrong_mode") todo.push({ text: `La clé Stripe n'est pas une clé ${mode} : elle est refusée.` });
  if (!process.env.STRIPE_WEBHOOK_SECRET) {
    todo.push({ text: "Secret du webhook absent (STRIPE_WEBHOOK_SECRET) : aucun paiement ne peut être confirmé." });
  }
  if (!emailConfigured()) {
    todo.push({ text: "Envoi d'e-mails non configuré (RESEND_API_KEY, STORE_EMAIL_FROM) : les messages sont simulés." });
  }
  const legal = [
    [s.legal.ownerName, "responsable"],
    [s.legal.siret, "SIRET"],
    [s.legal.address, "adresse"],
    [s.legal.email, "e-mail"],
    [s.legal.phone, "téléphone"],
    [s.legal.vat, "TVA"],
    [s.legal.mediator, "médiateur"],
  ]
    .filter(([v]) => !v)
    .map(([, label]) => label);
  if (legal.length > 0) {
    todo.push({ text: `Informations légales de ${s.legal.sellerName} : ${legal.join(", ")}.`, href: settings });
  }
  if (!s.notificationEmail) todo.push({ text: "E-mail de notification des commandes.", href: settings });
  if (!s.contactEmail) todo.push({ text: "E-mail de contact pour les clients.", href: settings });
  if (s.pickupEnabled && !s.pickupDetails) todo.push({ text: "Lieu et modalités du retrait au club.", href: settings });
  if (!s.deliveryEstimate) todo.push({ text: "Délai de remise annoncé aux clients.", href: settings });
  for (const p of products.filter((x) => x.active && x.category === "Maillots")) {
    const unknown = p.sizes.map((x) => x.label).filter((label) => !shirtSizes.includes(label));
    if (unknown.length > 0) {
      todo.push({
        text: `${p.name} : tailles absentes du tableau du fournisseur (${unknown.join(", ")}).`,
        href: "/admin/boutique/produits",
      });
    }
  }
  const noCommission = products.filter((p) => p.commissionCents == null);
  if (noCommission.length > 0) {
    todo.push({
      text: `Commission à définir (comptée 0 €) : ${noCommission.map((p) => p.name).join(", ")}.`,
      href: "/admin/boutique/produits",
    });
  }
  return todo;
}
