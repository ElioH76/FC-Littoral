import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LegalLinks } from "@/components/boutique/precommande/StoreHome";
import { StoreShell, StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { WithdrawalForm } from "@/components/boutique/precommande/WithdrawalForm";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";

export const metadata: Metadata = { title: "Renoncer au contrat", robots: { index: false } };
export const revalidate = 3600;

/** Rétractation en ligne : reste accessible après la clôture des ventes. */
export default async function WithdrawalPage() {
  if (!storeEnabled()) notFound();
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  return (
    <>
      <StoreShell
        title="Renoncer au contrat"
        intro="Vous pouvez changer d'avis jusqu'à 14 jours après avoir reçu votre commande, sans donner de raison."
        back={{ href: "/boutique", label: "Retour à la boutique" }}
      >
        <p className="mb-8 max-w-2xl text-bone-dim">
          Les maillots floqués avec un nom ou un numéro sont personnalisés : ce droit ne les
          concerne pas. Les détails sont dans les{" "}
          <Link href="/boutique/cgv#retractation" className="text-bone underline underline-offset-4">
            conditions générales de vente
          </Link>
          .
        </p>
        <WithdrawalForm />
      </StoreShell>
      <LegalLinks settings={store.settings} products={store.products} />
    </>
  );
}
