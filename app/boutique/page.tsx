import type { Metadata } from "next";

import { LegacyShopPage } from "@/components/boutique/LegacyShopPage";
import { StoreHome } from "@/components/boutique/precommande/StoreHome";
import { StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { pageMetadata } from "@/lib/seo";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";

export async function generateMetadata(): Promise<Metadata> {
  const store = storeEnabled() ? await getStorefront() : null;
  return pageMetadata({
    title: store?.settings.name ?? "Boutique",
    description:
      "La boutique officielle du F.C. Littoral : maillots, textile et accessoires aux couleurs du club.",
    path: "/boutique",
  });
}

// Page mise en cache et régénérée dès qu'un produit ou un réglage change dans
// l'admin (invalidation par tag) : l'afficher ne consomme presque rien.
export const revalidate = 3600;

export default async function BoutiquePage() {
  if (!storeEnabled()) return <LegacyShopPage />;
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  return <StoreHome store={store} />;
}
