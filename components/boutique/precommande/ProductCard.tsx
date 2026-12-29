import Image from "next/image";
import Link from "next/link";

import { formatCents } from "@/lib/store/format";
import type { StoreProduct } from "@/lib/store/types";

export function isSoldOut(p: StoreProduct): boolean {
  return p.remaining === 0 || p.sizes.every((s) => s.remaining === 0);
}

export function ProductCard({
  product,
  priority,
  starred,
}: {
  product: StoreProduct;
  priority?: boolean;
  /** Astérisque renvoyant au minimum de ventes, affiché sous la grille. */
  starred?: boolean;
}) {
  const soldOut = isSoldOut(product);
  return (
    <article className="group relative flex flex-col border border-white/10 bg-ink-800 transition-colors duration-300 focus-within:border-gold hover:border-gold">
      <div className="relative aspect-[4/5] overflow-hidden bg-ink-600 lg:aspect-[6/5]">
        <Image
          src={product.images[0] ?? "/logo.png"}
          alt={`${product.name} FC Littoral`}
          fill
          priority={priority}
          sizes="(max-width: 1024px) 50vw, 620px"
          className="object-contain pt-9 transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
        />
        <span
          className={`absolute left-0 top-0 px-2.5 py-1 text-[0.7rem] font-bold ${
            soldOut ? "bg-bone text-ink" : "bg-forest text-white"
          }`}
        >
          {soldOut ? "Épuisé" : "Collection officielle"}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-3.5 sm:p-5">
        <h3 className="font-heading text-base font-extrabold text-bone sm:text-lg">
          {/* Toute la carte est cliquable, avec un seul lien pour les lecteurs d'écran. */}
          <Link
            href={`/boutique/${product.slug}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {product.name}
          </Link>
        </h3>
        <p className="mt-1.5 line-clamp-2 flex-1 text-sm text-bone-dim">{product.description}</p>
        <p className="mt-3 font-display text-2xl text-gold-bright">
          {formatCents(product.priceCents)} <span className="font-sans text-xs text-bone-dim">TTC{starred && " *"}</span>
        </p>
        <span
          aria-hidden
          className="mt-3 flex h-11 items-center justify-center rounded-md border border-white/20 font-heading text-sm font-extrabold text-bone transition-colors group-hover:border-gold group-hover:bg-gold group-hover:text-ink"
        >
          Découvrir
        </span>
      </div>
    </article>
  );
}
