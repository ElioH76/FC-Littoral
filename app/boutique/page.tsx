import type { Metadata } from "next";

import { LegacyShopPage } from "@/components/boutique/LegacyShopPage";
import { ComingSoon } from "@/components/boutique/precommande/ComingSoon";
import { StoreHome } from "@/components/boutique/precommande/StoreHome";
import { StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { pageMetadata } from "@/lib/seo";
import { storeEnabled } from "@/lib/store/db";
import { notYetOpen } from "@/lib/store/format";
import { getVisitorStorefront } from "@/lib/store/preview";

export async function generateMetadata(): Promise<Metadata> {
  const store = storeEnabled() ? await getVisitorStorefront() : null;
  return pageMetadata({
    title: store?.settings.name ?? "Boutique",
    description:
      "La boutique officielle du F.C. Littoral : maillots, textile et accessoires aux couleurs du club.",
    path: "/boutique",
  });
}

export default async function BoutiquePage() {
  if (!storeEnabled()) return <LegacyShopPage />;
  const store = await getVisitorStorefront();
  if (!store) return <StoreUnavailable />;
  if (notYetOpen(store.settings)) {
    const { opensAt, closesAt, override } = store.settings;
    return <ComingSoon sale={{ opensAt, closesAt, override }} renderedAt={Date.now()} />;
  }
  return <StoreHome store={store} />;
}
