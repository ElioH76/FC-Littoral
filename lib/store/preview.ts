import "server-only";

import { isAuthenticated } from "@/lib/admin";
import { getStorefront, type Storefront } from "@/lib/store/catalog";
import { notYetOpen } from "@/lib/store/format";
import type { StoreSettings } from "@/lib/store/types";

/**
 * Accès anticipé : avant l'ouverture, seul un administrateur connecté voit la
 * boutique et peut y commander, pour l'essayer en conditions réelles. Une
 * fermeture forcée vaut pour tout le monde.
 */
export function adminPreview(settings: Pick<StoreSettings, "opensAt" | "override">): boolean {
  return settings.override === "auto" && notYetOpen(settings) && isAuthenticated();
}

/** Vitrine telle que ce visiteur doit la voir (déjà ouverte pour l'administrateur). */
export async function getVisitorStorefront(): Promise<Storefront | null> {
  const store = await getStorefront();
  if (!store || !adminPreview(store.settings)) return store;
  return { ...store, settings: { ...store.settings, override: "open" } };
}
