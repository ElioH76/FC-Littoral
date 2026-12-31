import type { Metadata } from "next";

import { LegacyShopPage } from "@/components/boutique/LegacyShopPage";
import { ComingSoon } from "@/components/boutique/precommande/ComingSoon";
import { StoreHome } from "@/components/boutique/precommande/StoreHome";
import { StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { pageMetadata } from "@/lib/seo";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";
import { notYetOpen } from "@/lib/store/format";

export async function generateMetadata(): Promise<Metadata> {
  const store = storeEnabled() ? await getStorefront() : null;
  return pageMetadata({
    title: store?.settings.name ?? "Boutique",
    description:
      "La boutique officielle du F.C. Littoral : maillots, textile et accessoires aux couleurs du club.",
    path: "/boutique",
  });
}

export default async function BoutiquePage() {
  if (!storeEnabled()) return <LegacyShopPage />;
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  if (notYetOpen(store.settings)) {
    const { opensAt, closesAt, override } = store.settings;
    return <ComingSoon sale={{ opensAt, closesAt, override }} renderedAt={Date.now()} />;
  }
  return <StoreHome store={store} />;
}
