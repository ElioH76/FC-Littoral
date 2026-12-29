import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CartView } from "@/components/boutique/precommande/CartView";
import { StoreShell, StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";

export const metadata: Metadata = { title: "Panier", robots: { index: false } };
export const revalidate = 3600;

export default async function CartPage() {
  if (!storeEnabled()) notFound();
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  const { opensAt, closesAt, override } = store.settings;
  return (
    <StoreShell title="Votre panier">
      <CartView
        products={store.products}
        sale={{ opensAt, closesAt, override }}
        renderedAt={Date.now()}
      />
    </StoreShell>
  );
}
