import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProductDetail } from "@/components/boutique/precommande/ProductDetail";
import { StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { pageMetadata } from "@/lib/seo";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";

type Props = { params: { slug: string } };

export const revalidate = 3600;

/** Fiches générées à la première visite, puis servies depuis le cache. */
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const store = storeEnabled() ? await getStorefront() : null;
  const product = store?.products.find((p) => p.slug === params.slug);
  if (!product) return { title: "Boutique" };
  return pageMetadata({
    title: product.name,
    description: product.description || `${product.name}, collection officielle du F.C. Littoral.`,
    path: `/boutique/${product.slug}`,
    images: product.images[0] ? [{ url: product.images[0], alt: product.name }] : undefined,
  });
}

export default async function ProductPage({ params }: Props) {
  if (!storeEnabled()) notFound();
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  const product = store.products.find((p) => p.slug === params.slug);
  if (!product) notFound();
  const { opensAt, closesAt, override, minimumQuantity } = store.settings;
  return (
    <section className="container py-8 md:py-14">
      <ProductDetail
        key={product.id}
        product={product}
        sale={{ opensAt, closesAt, override }}
        renderedAt={Date.now()}
        minimum={product.category === "Maillots" ? minimumQuantity : 0}
      />
    </section>
  );
}
