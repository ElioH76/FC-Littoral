import type { Metadata } from "next";
import Link from "next/link";

import { Info, LegalPage } from "@/components/boutique/precommande/LegalPage";
import { formatCents, formatDateTime } from "@/lib/store/format";

export const metadata: Metadata = { title: "Conditions générales de vente" };
export const revalidate = 3600;

/** Trame à faire relire et compléter par Lemnos avant toute vente réelle. */
export default function TermsPage() {
  return (
    <LegalPage title="Conditions générales de vente">
      {(s) => (
        <>
          <h2>1. Vendeur</h2>
          <p>
            Les ventes sont conclues avec <strong>{s.legal.sellerName}</strong>. Ses coordonnées
            figurent dans les <Link href="/boutique/mentions-legales">mentions légales</Link>.
          </p>
          <h2>2. Précommandes</h2>
          <p>
            Les articles sont commandés au fournisseur après la clôture des ventes.
            {s.closesAt && ` La clôture est prévue le ${formatDateTime(s.closesAt)} (heure de Paris).`}{" "}
            Passé ce délai, aucune nouvelle commande n&apos;est acceptée. Un paiement ouvert juste
            avant la clôture peut être terminé dans la demi-heure qui suit.
          </p>
          {s.minimumQuantity > 0 && (
            <p>
              Les maillots ne sont fabriqués que si au moins {s.minimumQuantity} sont commandés, tous
              modèles confondus, à la clôture des ventes. Si ce minimum n&apos;est pas atteint, les
              commandes sont annulées et intégralement remboursées, livraison comprise, sur la carte
              utilisée pour le paiement.
            </p>
          )}
          <p>
            Avant l&apos;envoi de la commande au fournisseur, vous pouvez demander au vendeur de
            corriger une taille, un flocage ou vos coordonnées.
          </p>
          <h2>3. Prix et paiement</h2>
          <p>
            Les prix sont en euros, toutes taxes comprises. Le paiement par carte, traité par
            Stripe, est exigé à la commande. La commande est ferme une fois le paiement confirmé.
          </p>
          <h2>4. Livraison et retrait</h2>
          <ul>
            {s.pickupEnabled && (
              <li>
                Retrait au club, gratuit : <Info value={s.pickupDetails} label="Lieu et modalités" />
              </li>
            )}
            {s.shippingEnabled && s.shippingFeeCents != null && (
              <li>Livraison à domicile : {formatCents(s.shippingFeeCents)}.</li>
            )}
            <li>Délai : <Info value={s.deliveryEstimate} label="Délai de remise" /></li>
          </ul>
          <h2>5. Droit de rétractation</h2>
          <p>
            Vous disposez de 14 jours après réception pour changer d&apos;avis, sans justification.
            Écrivez au vendeur, puis renvoyez l&apos;article dans les 14 jours suivants.
            Ce droit ne s&apos;applique pas aux articles personnalisés, notamment avec un nom ou un numéro
            (article L221-28 du Code de la consommation).
          </p>
          <h2>6. Garanties</h2>
          <p>
            Tous les articles, personnalisés ou non, bénéficient de la garantie légale de conformité
            et de la garantie contre les vices cachés. En cas de défaut, contactez le vendeur.
          </p>
          <h2>7. Réclamations et médiation</h2>
          <p>
            Réclamations : <Info value={s.legal.email || s.contactEmail} label="E-mail" />.
          </p>
          <p>
            À défaut d&apos;accord, vous pouvez saisir gratuitement le médiateur de la consommation :{" "}
            <Info value={s.legal.mediator} label="Médiateur" />.
          </p>
          <h2>8. Droit applicable</h2>
          <p>Ces conditions sont soumises au droit français.</p>
        </>
      )}
    </LegalPage>
  );
}
