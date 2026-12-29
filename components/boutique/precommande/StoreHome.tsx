import Image from "next/image";
import Link from "next/link";

import { MinimumNote } from "@/components/boutique/precommande/MinimumBar";
import { ProductCard } from "@/components/boutique/precommande/ProductCard";
import { Countdown, MinimumProgress } from "@/components/boutique/precommande/sale";
import { Button } from "@/components/ui/button";
import type { Storefront } from "@/lib/store/catalog";
import { DELIVERY_LATER } from "@/lib/store/format";
import { CATEGORIES, type PublicSettings, type StoreProduct } from "@/lib/store/types";

export function StoreHome({ store }: { store: Storefront }) {
  const { settings, products, shirtsSold } = store;
  const groups = CATEGORIES.map((category) => ({
    category,
    items: products.filter((p) => p.category === category),
  })).filter((g) => g.items.length > 0);
  const sale = {
    opensAt: settings.opensAt,
    closesAt: settings.closesAt,
    override: settings.override,
  };

  return (
    <>
      <section className="border-b border-white/10">
        <div className="grid lg:min-h-[620px] lg:grid-cols-2">
          <div className="container flex flex-col items-start justify-center py-10 md:py-14 lg:mr-0 lg:max-w-[620px] lg:pr-12">
            <h1 className="display text-[clamp(2.9rem,8.2vw,5.6rem)] text-bone">
              {settings.heroTitle}
            </h1>
            {settings.heroSubtitle && (
              <p className="mt-5 text-lg text-bone-dim md:text-xl">{settings.heroSubtitle}</p>
            )}
            <div className="mt-8 w-full">
              <Countdown sale={sale} renderedAt={Date.now()} />
              <MinimumProgress
                sale={sale}
                renderedAt={Date.now()}
                sold={shirtsSold}
                minimum={settings.minimumQuantity}
              />
            </div>
            <Button asChild size="lg" className="mt-8 rounded-md">
              <a href="#collection">Voir la collection</a>
            </Button>
          </div>
          <div className="relative h-[340px] bg-ink-600 sm:h-[480px] lg:h-auto">
            <Image
              src={settings.bannerUrl}
              alt="Collection officielle du FC Littoral"
              fill
              priority
              sizes="(max-width: 1024px) 100vw, 50vw"
              className="object-contain p-5 sm:p-8 lg:p-10"
            />
          </div>
        </div>
        <div className="flex h-1.5" aria-hidden>
          <span className="flex-1 bg-gold" />
          <span className="flex-1 bg-forest" />
        </div>
      </section>

      <section id="collection" className="container scroll-mt-32 py-14 md:py-20">
        {groups.length === 0 && (
          <p className="border border-white/10 bg-ink-800 p-8 text-center text-bone-dim">
            Les articles de la collection arrivent bientôt.
          </p>
        )}
        {groups.map(({ category, items }) => (
          <div key={category} className="mb-14 last:mb-0">
            <h2 className="mb-6 text-2xl font-black text-bone md:text-3xl">{category}</h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-5">
              {items.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  starred={category === "Maillots" && settings.minimumQuantity > 0}
                />
              ))}
            </div>
            {category === "Maillots" && settings.minimumQuantity > 0 && (
              <MinimumNote minimum={settings.minimumQuantity} className="mt-4" />
            )}
          </div>
        ))}
      </section>

      <section className="border-t border-white/10 bg-ink-800">
        <div className="container grid gap-10 py-14 md:py-20 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
          <div>
            <h2 className="text-2xl font-black text-bone md:text-3xl">
              FC Littoral × {settings.legal.sellerName}
            </h2>
            <p className="mt-4 max-w-prose leading-relaxed text-bone-dim">
              {settings.legal.sellerName} vend la collection, encaisse les paiements et suit votre
              commande jusqu&apos;à sa remise. Chaque maillot vendu rapporte une commission au club.
            </p>
          </div>
          <ol className="divide-y divide-white/10 border-y border-white/10">
            {[
              ["Vous commandez", "Choisissez la taille et le flocage, puis réglez par carte."],
              [
                "La boutique ferme",
                settings.minimumQuantity > 0
                  ? `À partir de ${settings.minimumQuantity} maillots, la commande part chez le fournisseur. Sinon, tout le monde est remboursé.`
                  : "À la date limite, toutes les commandes sont regroupées pour le fournisseur.",
              ],
              ["Vous êtes prévenu", settings.deliveryEstimate || DELIVERY_LATER],
            ].map(([title, detail], i) => (
              <li key={title} className="flex gap-5 py-5">
                <span className="font-display text-3xl leading-none text-gold-bright" aria-hidden>
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-bone">{title}</h3>
                  <p className="mt-1 text-bone-dim">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <LegalLinks settings={settings} products={products} />
    </>
  );
}

export function LegalLinks({
  settings: { contactEmail, contactPhone },
  products,
}: {
  products: StoreProduct[];
  settings: Pick<PublicSettings, "contactEmail" | "contactPhone">;
}) {
  const link = "underline underline-offset-4 hover:text-gold-bright";
  return (
    <nav
      aria-label="Informations légales de la boutique"
      className="container flex flex-wrap gap-x-6 gap-y-3 border-t border-white/10 py-6 text-sm text-bone-dim"
    >
      <Link href="/boutique/cgv" className={link}>Conditions générales de vente</Link>
      <Link href="/boutique/confidentialite" className={link}>Confidentialité</Link>
      <Link href="/boutique/mentions-legales" className={link}>Vendeur et mentions légales</Link>
      {/* Seulement si un article sans flocage est en vente. Libellé imposé par la loi. */}
      {products.some((p) => !p.personalization) && (
        <Link href="/boutique/retractation" className={link}>Renoncer au contrat ici</Link>
      )}
      {contactEmail && (
        <a href={`mailto:${contactEmail}`} className={link}>Contacter la boutique</a>
      )}
      {contactPhone && (
        <a href={`tel:${contactPhone.replace(/[^\d+]/g, "")}`} className={link}>{contactPhone}</a>
      )}
    </nav>
  );
}
