import { unstable_noStore as noStore } from "next/cache";

import { Shop } from "@/components/boutique/Shop";
import { KitStripe } from "@/components/sections/KitStripe";
import { PageHeader } from "@/components/sections/PageHeader";
import { getProducts } from "@/lib/data";

/**
 * Ancienne boutique (commande sans paiement, transmise au Google Sheet).
 * Affichée tant qu'aucune base Postgres n'est configurée : voir docs/PRECOMMANDE.md.
 */
export async function LegacyShopPage() {
  // Rendu à la demande, comme avant : reflète toujours le catalogue de l'admin.
  noStore();
  const products = await getProducts();

  return (
    <>
      <PageHeader
        eyebrow="Les couleurs du club"
        title="Boutique"
        description={
          products.length > 0
            ? "Maillots, textile et accessoires officiels du F.C. Littoral. Commande en quelques clics : tu choisis, tu personnalises, et le règlement se fait au club."
            : "Maillots, textile et accessoires aux couleurs du F.C. Littoral : la boutique du club ouvre bientôt."
        }
      />
      <KitStripe />
      <Shop products={products} />
    </>
  );
}
