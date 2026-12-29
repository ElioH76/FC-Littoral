import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { OrderSummary } from "@/components/boutique/precommande/OrderSummary";
import { ClearCart, PaymentWatcher } from "@/components/boutique/precommande/PaymentWatcher";
import { StoreShell } from "@/components/boutique/precommande/StoreShell";
import { getStorefront } from "@/lib/store/catalog";
import { storeEnabled } from "@/lib/store/db";
import { DELIVERY_LATER, PICKUP_LATER } from "@/lib/store/format";
import { getOrderByToken } from "@/lib/store/orders";

export const metadata: Metadata = {
  title: "Votre commande",
  robots: { index: false },
  referrer: "no-referrer", // l'adresse contient le jeton de la commande
};
export const dynamic = "force-dynamic";

type Props = { searchParams: { commande?: string | string[] } };

const link = "font-bold text-gold-bright underline underline-offset-4";

export default async function ConfirmationPage({ searchParams }: Props) {
  if (!storeEnabled()) notFound();
  const token = typeof searchParams.commande === "string" ? searchParams.commande : "";
  const order = await getOrderByToken(token);
  if (!order) notFound();
  const settings = (await getStorefront())?.settings;

  if (order.paymentStatus === "pending") {
    return (
      <StoreShell
        title="Paiement en attente"
        intro={`Commande ${order.number}. Nous attendons la confirmation de Stripe.`}
      >
        <PaymentWatcher token={token} />
      </StoreShell>
    );
  }
  if (order.paymentStatus === "expired" || order.paymentStatus === "cancelled") {
    return (
      <StoreShell
        title="Paiement non effectué"
        intro={`La commande ${order.number} n'a pas été payée. Vous n'avez pas été débité.`}
      >
        <Link href="/boutique/panier" className={link}>Retourner au panier</Link>
      </StoreShell>
    );
  }

  const contact = settings?.contactEmail || settings?.legal.email;
  const refunded = order.paymentStatus === "refunded";
  return (
    <StoreShell
      title={refunded ? "Commande remboursée" : "Paiement réussi"}
      intro={
        refunded
          ? "Le montant de cette commande vous a été remboursé."
          : `Merci ${order.firstName}. Votre précommande est confirmée, un e-mail récapitulatif vous est destiné.`
      }
    >
      <ClearCart orderToken={token} />
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_1.2fr] lg:gap-14">
        <div>
          <p className="text-sm text-bone-dim">Numéro de commande</p>
          <p className="mt-1 font-display text-4xl text-gold-bright">{order.number}</p>
          <p className="mt-6 max-w-prose text-bone-dim">
            {order.deliveryMode === "pickup"
              ? settings?.pickupDetails || `Retrait au club. ${PICKUP_LATER}`
              : "Livraison à l'adresse indiquée lors de la commande."}
          </p>
          {!refunded && settings && settings.minimumQuantity > 0 && order.deliveryStatus === "en_attente" && (
            <p className="mt-2 max-w-prose text-bone-dim">
              Les maillots sont fabriqués si au moins {settings.minimumQuantity} sont commandés. Sinon,
              vous êtes remboursé intégralement.
            </p>
          )}
          {!refunded && order.deliveryStatus === "en_attente" && (
            <p className="mt-2 text-bone-dim">{settings?.deliveryEstimate || DELIVERY_LATER}</p>
          )}
          {contact && (
            <p className="mt-4 text-bone-dim">
              Une erreur de taille ou de flocage, une question ? <a href={`mailto:${contact}`} className={link}>{contact}</a>
            </p>
          )}
          <Link href="/boutique" className={`${link} mt-8 inline-block`}>Retour à la boutique</Link>
        </div>
        <OrderSummary order={order} />
      </div>
    </StoreShell>
  );
}
