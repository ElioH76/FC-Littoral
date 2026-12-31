import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ProductDetail } from "@/components/boutique/precommande/ProductDetail";
import { StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { pageMetadata } from "@/lib/seo";
import { storeEnabled } from "@/lib/store/db";
import { notYetOpen } from "@/lib/store/format";
import { getVisitorStorefront } from "@/lib/store/preview";

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const store = storeEnabled() ? await getVisitorStorefront() : null;
  const product = store?.products.find((p) => p.slug === params.slug);
  if (!product || !store || notYetOpen(store.settings)) return { title: "Boutique" };
  return pageMetadata({
    title: product.name,
    description: product.description || `${product.name}, collection officielle du F.C. Littoral.`,
    path: `/boutique/${product.slug}`,
    images: product.images[0] ? [{ url: product.images[0], alt: product.name }] : undefined,
  });
}

export default async function ProductPage({ params }: Props) {
  if (!storeEnabled()) notFound();
  const store = await getVisitorStorefront();
  if (!store) return <StoreUnavailable />;
  if (notYetOpen(store.settings)) redirect("/boutique");
  const product = store.products.find((p) => p.slug === params.slug);
  if (!product) notFound();
  const { opensAt, closesAt, override } = store.settings;
  return (
    <section className="container py-8 md:py-14">
      <ProductDetail
        key={product.id}
        product={product}
        sale={{ opensAt, closesAt, override }}
        renderedAt={Date.now()}
      />
    </section>
  );
}
