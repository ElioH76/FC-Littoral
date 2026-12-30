import Link from "next/link";

import { CartProvider } from "@/components/boutique/precommande/cart";
import { StoreBar } from "@/components/boutique/precommande/StoreBar";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";
import { STORE_MODE } from "@/lib/store/stripe";

export default async function BoutiqueLayout({ children }: { children: React.ReactNode }) {
  if (!storeEnabled()) return <>{children}</>; // ancienne boutique, inchangée
  const store = await getStorefront();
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
      {store && (
        <StoreBar logoUrl={store.settings.logoUrl} seller={store.settings.legal.sellerName} />
      )}
      {children}
    </CartProvider>
  );
}
