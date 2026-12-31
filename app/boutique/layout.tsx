import Link from "next/link";

import { CartProvider } from "@/components/boutique/precommande/cart";
import { StoreBar } from "@/components/boutique/precommande/StoreBar";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";
import { formatDateTime, notYetOpen } from "@/lib/store/format";
import { adminPreview } from "@/lib/store/preview";
import { STORE_MODE } from "@/lib/store/stripe";

// L'ouverture se joue à la seconde près : les pages sont rendues à la demande. Le
// catalogue, lui, reste en cache (getStorefront) : la base n'est pas réveillée.
export const dynamic = "force-dynamic";

export default async function BoutiqueLayout({ children }: { children: React.ReactNode }) {
  if (!storeEnabled()) return <>{children}</>; // ancienne boutique, inchangée
  const store = await getStorefront();
  const preview = store !== null && adminPreview(store.settings);
  return (
    <CartProvider>
      {STORE_MODE === "test" && (
        <p className="bg-gold px-4 py-2 text-center text-sm font-bold text-ink">
          Boutique en test : aucun paiement réel, aucune commande ne sera livrée.{" "}
          <Link href="/boutique/test" className="whitespace-nowrap underline underline-offset-4">
            Cartes fictives et fiche de test
          </Link>
        </p>
      )}
      {preview && (
        <p className="bg-forest px-4 py-2 text-center text-sm font-bold text-white">
          Accès admin avant l&apos;ouverture du {formatDateTime(store.settings.opensAt!)} : toi seul
          vois la boutique.{STORE_MODE === "live" && " Attention, les paiements sont réels."}
        </p>
      )}
      {store && (preview || !notYetOpen(store.settings)) && (
        <StoreBar logoUrl={store.settings.logoUrl} seller={store.settings.legal.sellerName} />
      )}
      {children}
    </CartProvider>
  );
}
