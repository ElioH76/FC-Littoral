"use client";

import Image from "next/image";
import Link from "next/link";
import { Trash2 } from "lucide-react";

import { resolveCart, useCart } from "@/components/boutique/precommande/cart";
import { SaleNotice, useSale, type SaleDates } from "@/components/boutique/precommande/sale";
import { QuantityStepper, squared } from "@/components/boutique/precommande/ui";
import { Button } from "@/components/ui/button";
import { formatCents, printLabel } from "@/lib/store/format";
import type { StoreProduct } from "@/lib/store/types";

export function EmptyCart() {
  return (
    <div className="border border-white/10 bg-ink-800 px-6 py-14 text-center">
      <p className="font-heading text-lg font-bold text-bone">Votre panier est vide.</p>
      <Button asChild className={`${squared} mt-6`}>
        <Link href="/boutique#collection">Voir la collection</Link>
      </Button>
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Chargement du panier">
      <div className="h-32 animate-pulse bg-ink-800" />
      <div className="h-32 animate-pulse bg-ink-800" />
    </div>
  );
}

export function CartView({
  products,
  sale,
  renderedAt,
}: {
  products: StoreProduct[];
  sale: SaleDates;
  renderedAt: number;
}) {
  const cart = useCart();
  const { phase } = useSale(sale, renderedAt);
  if (!cart.ready) return <CartSkeleton />;
  if (cart.lines.length === 0) return <EmptyCart />;
  const { resolved, subtotalCents, valid } = resolveCart(cart.lines, products);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1fr_340px]">
      <ul className="divide-y divide-white/10 border-y border-white/10">
        {resolved.map(({ line, product, max, problem }, index) => (
          <li key={index} className="grid grid-cols-[76px_1fr] gap-4 py-5 sm:grid-cols-[100px_1fr]">
            <div className="relative aspect-[4/5] bg-ink-600">
              <Image
                src={product?.images[0] ?? "/logo.png"}
                alt=""
                fill
                sizes="100px"
                className="object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-bone">{product?.name ?? line.slug}</h2>
                  {printLabel(line) && (
                    <p className="mt-0.5 text-sm text-bone-dim">Flocage : {printLabel(line)}</p>
                  )}
                </div>
                <p className="shrink-0 font-display text-xl text-gold-bright">
                  {product ? formatCents(product.priceCents * line.quantity) : ""}
                </p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {product && product.sizes.length > 1 && (
                  <select
                    aria-label={`Taille : ${product.name}`}
                    value={line.size}
                    onChange={(e) => cart.update(index, { size: e.target.value })}
                    className="h-11 rounded-md border border-white/20 bg-ink px-3 text-base text-bone focus:border-gold focus:outline-none"
                  >
                    {!product.sizes.some((s) => s.label === line.size) && (
                      <option value={line.size}>{line.size}</option>
                    )}
                    {product.sizes.map((s) => (
                      <option key={s.label} value={s.label} disabled={s.remaining === 0}>
                        {s.label}
                        {s.remaining === 0 ? " (épuisé)" : ""}
                      </option>
                    ))}
                  </select>
                )}
                {product && (
                  <QuantityStepper
                    value={line.quantity}
                    max={Math.max(1, max)}
                    onChange={(quantity) => cart.update(index, { quantity })}
                    label={product.name}
                  />
                )}
                <button
                  type="button"
                  onClick={() => cart.remove(index)}
                  aria-label={`Supprimer ${product?.name ?? "l'article"} du panier`}
                  className="flex h-11 items-center gap-2 rounded-md text-sm font-semibold text-bone-dim transition-colors hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" aria-hidden /> Supprimer
                </button>
              </div>
              {problem && (
                <p role="alert" className="mt-2.5 text-sm text-red-300">
                  {problem} Modifiez ou supprimez cette ligne.
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <aside className="border border-white/10 bg-ink-800 p-5 sm:p-6 lg:sticky lg:top-40">
        <h2 className="text-lg font-extrabold text-bone">Récapitulatif</h2>
        <div className="mt-4 flex items-baseline justify-between">
          <span className="text-bone-dim">
            {cart.count} article{cart.count > 1 ? "s" : ""}
          </span>
          <span className="font-display text-2xl text-gold-bright">{formatCents(subtotalCents)}</span>
        </div>
        <p className="mt-1 text-sm text-bone-dim">Livraison ou retrait à l&apos;étape suivante.</p>
        <SaleNotice sale={sale} renderedAt={renderedAt} className="mt-5 bg-ink" />
        {phase === "open" && valid ? (
          <Button asChild size="lg" className={`${squared} mt-5 w-full`}>
            <Link href="/boutique/commande">Passer la commande</Link>
          </Button>
        ) : (
          <Button size="lg" className={`${squared} mt-5 w-full`} disabled>
            Passer la commande
          </Button>
        )}
        <Link
          href="/boutique#collection"
          className="mt-4 block text-center text-sm font-semibold text-bone-dim underline underline-offset-4 hover:text-gold-bright"
        >
          Continuer mes achats
        </Link>
      </aside>
    </div>
  );
}
