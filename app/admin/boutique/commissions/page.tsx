import type { Metadata } from "next";

import { AdminPage, Metric, Metrics } from "@/components/admin/boutique/AdminPage";
import { ActionButton } from "@/components/admin/boutique/OrderActions";
import { TransferForm } from "@/components/admin/boutique/TransferForm";
import { db } from "@/lib/store/db";
import { formatCents } from "@/lib/store/format";
import { getCommissionByProduct, getStats, getTransfers } from "@/lib/store/reports";

export const metadata: Metadata = {
  title: "Précommandes : commissions",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const day = (d: string) => d.split("-").reverse().join("/");
const cell = "px-4 py-3";

export default function CommissionsPage() {
  return (
    <AdminPage title="Commissions FC Littoral">
      {async (settings) => {
        const base = await db();
        const [stats, byProduct, transfers] = [
          await getStats(base),
          await getCommissionByProduct(base),
          await getTransfers(base),
        ];
        const seller = settings.legal.sellerName;
        const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
        return (
          <div className="space-y-12">
            <div>
              <Metrics>
                <Metric label="Commandes payées" value={String(stats.paidOrders)} />
                <Metric label="Articles vendus" value={String(stats.itemsSold)} />
                <Metric label="Chiffre d'affaires encaissé" value={formatCents(stats.revenueCents)} />
                <Metric label="Remboursements" value={formatCents(stats.refundedCents)} />
                <Metric
                  label={`Solde brut ${seller}`}
                  value={formatCents(stats.revenueCents - stats.refundedCents - stats.commissionCents)}
                />
                <Metric label="Commission totale du club" value={formatCents(stats.commissionCents)} />
                <Metric label="Déjà reversé" value={formatCents(stats.transferredCents)} />
                <Metric label="Reste dû au club" value={formatCents(stats.dueCents)} strong />
              </Metrics>
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-bone-dim">
                La commission porte sur les articles payés et non remboursés ; une commande en litige
                est suspendue. Le solde brut de {seller} n&apos;est pas un bénéfice : fabrication,
                livraison, frais de paiement et cotisations restent à déduire.
                {stats.dueCents < 0 &&
                  " Le reste dû est négatif : le club a reçu plus que la commission actuelle, à compenser sur le prochain reversement."}
              </p>
            </div>

            <section>
              <h2 className="mb-3 text-lg font-extrabold text-bone">Par produit</h2>
              {byProduct.length === 0 ? (
                <p className="text-sm text-bone-dim">Aucune vente pour le moment.</p>
              ) : (
                <div className="overflow-x-auto border border-white/10">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead className="bg-ink-800 text-bone-dim">
                      <tr>
                        <th className={cell}>Produit</th>
                        <th className={`${cell} text-right`}>Articles</th>
                        <th className={`${cell} text-right`}>Commission</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 text-bone">
                      {byProduct.map((p) => (
                        <tr key={p.reference}>
                          <td className={cell}>{p.name}</td>
                          <td className={`${cell} text-right tabular-nums`}>{p.quantity}</td>
                          <td className={`${cell} text-right font-bold tabular-nums`}>{formatCents(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section>
              <h2 className="text-lg font-extrabold text-bone">Enregistrer un reversement</h2>
              <p className="mb-5 mt-1 text-sm text-bone-dim">
                À remplir après avoir fait le virement depuis la banque. Le site n&apos;effectue aucun
                virement.
              </p>
              <TransferForm key={`${stats.dueCents}-${transfers.length}`} dueCents={stats.dueCents} today={today} />
            </section>

            <section>
              <h2 className="mb-3 text-lg font-extrabold text-bone">Historique des reversements</h2>
              {transfers.length === 0 ? (
                <p className="text-sm text-bone-dim">Aucun reversement enregistré.</p>
              ) : (
                <div className="overflow-x-auto border border-white/10">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead className="bg-ink-800 text-bone-dim">
                      <tr>
                        <th className={cell}>Date</th>
                        <th className={cell}>Référence</th>
                        <th className={cell}>Période</th>
                        <th className={`${cell} text-right`}>Montant</th>
                        <th className={cell}><span className="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 text-bone">
                      {transfers.map((t) => (
                        <tr key={t.id} className={t.cancelled ? "text-bone-dim line-through" : ""}>
                          <td className={cell}>{day(t.transfer_date)}</td>
                          <td className={cell}>{t.reference}</td>
                          <td className={cell}>{day(t.period_from)} au {day(t.period_to)}</td>
                          <td className={`${cell} text-right font-bold tabular-nums`}>{formatCents(t.amount_cents)}</td>
                          <td className={`${cell} text-right`}>
                            {t.cancelled ? (
                              <span className="inline-block no-underline">Annulé</span>
                            ) : (
                              <ActionButton
                                action="cancel-transfer"
                                id={t.id}
                                label="Annuler"
                                confirmText="Annuler cet enregistrement ? Il restera visible, barré, et ne sera plus déduit."
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        );
      }}
    </AdminPage>
  );
}
