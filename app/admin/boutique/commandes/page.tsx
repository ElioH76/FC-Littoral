import type { Metadata } from "next";
import Link from "next/link";

import { AdminPage, Pill } from "@/components/admin/boutique/AdminPage";
import { ExportLinks } from "@/components/admin/boutique/ExportLinks";
import { ExtraShirts } from "@/components/admin/boutique/ExtraShirts";
import { DELIVERY_TONES, PAYMENT_TONES, PREP_TONES } from "@/components/admin/boutique/status";
import { readProducts } from "@/lib/store/catalog";
import { db } from "@/lib/store/db";
import { listExtras } from "@/lib/store/extras";
import { formatCents, formatShort, printLabel } from "@/lib/store/format";
import { ORDERS_PER_PAGE, ORDER_FILTERS, listOrders, type OrderFilter } from "@/lib/store/reports";
import { DELIVERY_LABELS, ONE_SIZE, PAYMENT_LABELS, PREP_LABELS } from "@/lib/store/types";

export const metadata: Metadata = {
  title: "Précommandes : commandes",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type Props = { searchParams: Record<string, string | string[] | undefined> };

export default function OrdersPage({ searchParams }: Props) {
  const one = (k: string) => (typeof searchParams[k] === "string" ? (searchParams[k] as string) : "");
  const filter = (Object.hasOwn(ORDER_FILTERS, one("filtre")) ? one("filtre") : "toutes") as OrderFilter;
  const search = one("q").trim().slice(0, 80);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(one("page"), 10) || 1));
  const href = (next: { filtre?: string; page?: number }) => {
    const params = new URLSearchParams();
    const f = next.filtre ?? filter;
    if (f !== "toutes") params.set("filtre", f);
    if (search) params.set("q", search);
    if (next.page && next.page > 1) params.set("page", String(next.page));
    const qs = params.toString();
    return `/admin/boutique/commandes${qs ? `?${qs}` : ""}`;
  };

  return (
    <AdminPage title="Commandes">
      {async () => {
        const base = await db();
        const { orders, total } = await listOrders(base, filter, search, page);
        const [extras, products] = [await listExtras(base), await readProducts(base)];
        const pages = Math.max(1, Math.ceil(total / ORDERS_PER_PAGE));
        return (
          <div className="space-y-8">
            <ExportLinks />
            <ExtraShirts
              shirts={extras}
              options={products.map((p) => ({
                id: p.id,
                name: p.name,
                sizes: p.sizes.length ? p.sizes.map((s) => s.label) : [ONE_SIZE],
                personalization: p.personalization,
              }))}
            />
            <div className="space-y-4">
              <nav aria-label="Filtrer les commandes" className="flex gap-2 overflow-x-auto pb-1">
                {Object.entries(ORDER_FILTERS).map(([key, f]) => (
                  <Link
                    key={key}
                    href={href({ filtre: key })}
                    aria-current={key === filter ? "page" : undefined}
                    className={`whitespace-nowrap rounded-md border px-3.5 py-2 text-sm font-bold transition-colors ${
                      key === filter
                        ? "border-gold bg-gold text-ink"
                        : "border-white/15 text-bone-dim hover:border-gold hover:text-bone"
                    }`}
                  >
                    {f.label}
                  </Link>
                ))}
              </nav>
              <form className="flex max-w-md gap-2" role="search">
                {filter !== "toutes" && <input type="hidden" name="filtre" value={filter} />}
                <input
                  name="q"
                  type="search"
                  defaultValue={search}
                  placeholder="Numéro, nom ou e-mail"
                  aria-label="Rechercher une commande"
                  className="h-11 min-w-0 flex-1 rounded-md border border-white/20 bg-ink px-3 text-sm text-bone focus:border-gold focus:outline-none"
                />
                <button className="h-11 rounded-md border border-white/20 px-4 text-sm font-bold text-bone hover:border-gold">
                  Chercher
                </button>
              </form>
            </div>

            {orders.length === 0 ? (
              <p className="border border-white/10 bg-ink-800 p-8 text-center text-bone-dim">
                Aucune commande {search ? "pour cette recherche" : "dans cette catégorie"}.
              </p>
            ) : (
              <div className="overflow-x-auto border border-white/10">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="bg-ink-800 text-bone-dim">
                    <tr>
                      {["Commande", "Client", "Articles", "Montant", "Paiement", "Préparation", "Livraison"].map(
                        (h) => (
                          <th key={h} scope="col" className="px-4 py-3 font-semibold">{h}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {orders.map((o) => (
                      <tr key={o.id} className="align-top hover:bg-ink-800">
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/boutique/commandes/${o.id}`}
                            className="whitespace-nowrap font-bold text-gold-bright underline underline-offset-4"
                          >
                            {o.number}
                          </Link>
                          <span className="mt-0.5 block whitespace-nowrap text-bone-dim">
                            {formatShort(o.createdAt)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-bone">
                          {o.firstName} {o.lastName}
                          <span className="block text-bone-dim">{o.email}</span>
                        </td>
                        <td className="px-4 py-3">
                          <ul className="space-y-0.5">
                            {o.items.map((i) => (
                              <li key={i.id} className="text-bone">
                                {i.quantity} × {i.name}{" "}
                                <span className="text-bone-dim">
                                  {i.size}
                                  {printLabel(i) && ` (${printLabel(i)})`}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-bold text-bone">
                          {formatCents(o.totalCents)}
                          {o.refundedCents > 0 && (
                            <span className="block font-normal text-bone-dim">
                              −{formatCents(o.refundedCents)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Pill tone={PAYMENT_TONES[o.paymentStatus]}>{PAYMENT_LABELS[o.paymentStatus]}</Pill>
                        </td>
                        <td className="px-4 py-3">
                          {o.paidAt && <Pill tone={PREP_TONES[o.prepStatus]}>{PREP_LABELS[o.prepStatus]}</Pill>}
                        </td>
                        <td className="px-4 py-3">
                          {o.paidAt && (
                            <Pill tone={DELIVERY_TONES[o.deliveryStatus]}>{DELIVERY_LABELS[o.deliveryStatus]}</Pill>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pages > 1 && (
              <nav aria-label="Pages" className="flex items-center gap-4 text-sm text-bone-dim">
                {page > 1 && <Link className="font-bold text-gold-bright underline" href={href({ page: page - 1 })}>Précédente</Link>}
                Page {page} sur {pages}
                {page < pages && <Link className="font-bold text-gold-bright underline" href={href({ page: page + 1 })}>Suivante</Link>}
              </nav>
            )}
          </div>
        );
      }}
    </AdminPage>
  );
}
