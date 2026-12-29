import { notFound } from "next/navigation";

import { LegalLinks } from "@/components/boutique/precommande/StoreHome";
import { StoreShell, StoreUnavailable } from "@/components/boutique/precommande/StoreShell";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";
import type { PublicSettings, StoreProduct } from "@/lib/store/types";

/** Donnée légale : affiche clairement ce qui manque plutôt que de l'inventer. */
export function Info({ value, label }: { value: string; label: string }) {
  return value ? (
    <span className="whitespace-pre-line">{value}</span>
  ) : (
    <mark className="bg-gold/20 px-1.5 py-0.5 text-gold-bright">{label} : à compléter</mark>
  );
}

export async function LegalPage({
  title,
  children,
}: {
  title: string;
  children: (settings: PublicSettings, products: StoreProduct[]) => React.ReactNode;
}) {
  if (!storeEnabled()) notFound();
  const store = await getStorefront();
  if (!store) return <StoreUnavailable />;
  return (
    <>
      <StoreShell title={title} back={{ href: "/boutique", label: "Retour à la boutique" }}>
        <div className="max-w-[68ch] space-y-4 leading-relaxed text-bone-dim [&_a]:text-bone [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-10 [&_h2]:text-lg [&_h2]:font-extrabold [&_h2]:text-bone [&_li]:mt-1.5 [&_strong]:text-bone [&_ul]:list-disc [&_ul]:pl-5">
          {children(store.settings, store.products)}
        </div>
      </StoreShell>
      <LegalLinks settings={store.settings} products={store.products} />
    </>
  );
}
