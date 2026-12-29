"use client";

import Image from "next/image";
import Link from "next/link";
import { ShoppingBag } from "lucide-react";

import { useCart } from "@/components/boutique/precommande/cart";

/** Barre de la boutique : identité de la collection et accès permanent au panier. */
export function StoreBar({ logoUrl, seller }: { logoUrl: string; seller: string }) {
  const { count, ready } = useCart();
  return (
    <div className="sticky top-[68px] z-40 border-b border-white/10 bg-ink-800 md:top-[74px]">
      <div className="container flex h-14 items-center justify-between gap-3">
        <Link href="/boutique" className="flex min-w-0 items-center gap-2.5">
          <Image src={logoUrl} alt="" width={30} height={30} className="h-[30px] w-[30px] object-contain" />
          <span className="min-w-0 leading-tight">
            <span className="block font-heading text-[11px] font-extrabold uppercase text-bone sm:text-sm">
              Collection officielle
            </span>
            <span className="block truncate text-xs text-bone-dim">FC Littoral × {seller}</span>
          </span>
        </Link>
        <Link
          href="/boutique/panier"
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md border border-white/15 px-3.5 font-heading text-sm font-bold text-bone transition-colors hover:border-gold hover:text-gold-bright"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden />
          Panier
          <span
            className="min-w-6 rounded bg-gold px-1.5 py-0.5 text-center text-xs font-extrabold tabular-nums text-ink"
            aria-live="polite"
          >
            {ready ? count : 0}
            <span className="sr-only"> article{count > 1 ? "s" : ""}</span>
          </span>
        </Link>
      </div>
    </div>
  );
}
