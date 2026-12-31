import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CartView } from "@/components/boutique/precommande/CartView";
import { StoreShell, StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { storeEnabled } from "@/lib/store/db";
import { notYetOpen } from "@/lib/store/format";
import { getVisitorStorefront } from "@/lib/store/preview";

export const metadata: Metadata = { title: "Panier", robots: { index: false } };

export default async function CartPage() {
  if (!storeEnabled()) notFound();
  const store = await getVisitorStorefront();
  if (!store) return <StoreUnavailable />;
  if (notYetOpen(store.settings)) redirect("/boutique");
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
