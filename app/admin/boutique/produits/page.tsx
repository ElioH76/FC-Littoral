import type { Metadata } from "next";

import { AdminPage } from "@/components/admin/boutique/AdminPage";
import { ProductsManager } from "@/components/admin/boutique/ProductsManager";
import { readProducts } from "@/lib/store/catalog";
import { db } from "@/lib/store/db";

export const metadata: Metadata = {
  title: "Précommandes : produits",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default function StoreProductsPage() {
  return (
    <AdminPage title="Produits">
      {async () => <ProductsManager products={await readProducts(await db())} />}
    </AdminPage>
  );
}
