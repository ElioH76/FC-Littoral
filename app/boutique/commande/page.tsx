import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CheckoutForm } from "@/components/boutique/precommande/CheckoutForm";
import { StoreShell, StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";

export const metadata: Metadata = { title: "Commande", robots: { index: false } };
export const revalidate = 3600;

export default async function CheckoutPage() {
  if (!storeEnabled()) notFound();
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  const { minimumQuantity } = store.settings;
  return (
    <StoreShell title="Commande" back={{ href: "/boutique/panier", label: "Retour au panier" }}>
      <CheckoutForm
        products={store.products}
        settings={store.settings}
        renderedAt={Date.now()}
        // Une fois le minimum atteint, la condition ne concerne plus le client.
        minimum={store.shirtsSold < minimumQuantity ? minimumQuantity : 0}
      />
    </StoreShell>
  );
}
