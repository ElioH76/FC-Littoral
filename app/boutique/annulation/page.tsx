import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { StoreShell } from "@/components/boutique/precommande/StoreShell";
import { Button } from "@/components/ui/button";
import { storeEnabled } from "@/lib/store/db";
import { getOrderByToken, getResumeUrl } from "@/lib/store/orders";

export const metadata: Metadata = {
  title: "Paiement annulé",
  robots: { index: false },
  referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

type Props = { searchParams: { commande?: string | string[] } };

export default async function CancelledPage({ searchParams }: Props) {
  if (!storeEnabled()) notFound();
  const token = typeof searchParams.commande === "string" ? searchParams.commande : "";
  const order = await getOrderByToken(token);
  if (!order) notFound();
  if (order.paidAt) redirect(`/boutique/confirmation?commande=${token}`);
  const resume = await getResumeUrl(token);
  return (
    <StoreShell
      title="Paiement annulé"
      intro="Vous n'avez pas été débité. Votre panier est conservé."
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        {resume && (
          <Button asChild size="lg" className="rounded-md">
            <a href={resume}>Reprendre le paiement</a>
          </Button>
        )}
        <Button asChild size="lg" variant="outline" className="rounded-md">
          <Link href="/boutique/panier">Modifier mon panier</Link>
        </Button>
      </div>
    </StoreShell>
  );
}
