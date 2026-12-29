import type { Metadata } from "next";

import { Info, LegalPage } from "@/components/boutique/precommande/LegalPage";
import { club } from "@/data/club";

export const metadata: Metadata = { title: "Mentions légales de la boutique" };
export const revalidate = 3600;

export default function LegalNoticePage() {
  return (
    <LegalPage title="Mentions légales">
      {({ legal }) => (
        <>
          <h2>Vendeur</h2>
          <p>
            La boutique est exploitée par <strong>{legal.sellerName}</strong>, seul vendeur des
            articles et bénéficiaire des paiements.
          </p>
          <ul>
            <li>Forme juridique : <Info value={legal.legalForm} label="Forme juridique" /></li>
            <li>Responsable : <Info value={legal.ownerName} label="Nom du responsable" /></li>
            <li>SIRET : <Info value={legal.siret} label="SIRET" /></li>
            <li>Adresse : <Info value={legal.address} label="Adresse" /></li>
            <li>E-mail : <Info value={legal.email} label="E-mail" /></li>
            <li>Téléphone : <Info value={legal.phone} label="Téléphone" /></li>
            <li>TVA : <Info value={legal.vat} label="Régime de TVA" /></li>
          </ul>
          <h2>Club partenaire</h2>
          <p>
            {club.fullName}, {club.contact.address}. Le club prête son image à la collection et
            perçoit une commission sur les ventes. Il n&apos;encaisse pas les commandes.
          </p>
          <h2>Hébergement</h2>
          <p>
            Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis (
            <a href="https://vercel.com">vercel.com</a>).
          </p>
          <h2>Propriété intellectuelle</h2>
          <p>
            Le nom et le blason du FC Littoral appartiennent au club. Les textes, photos et visuels de
            la collection ne peuvent pas être réutilisés sans l&apos;accord de leur propriétaire.
          </p>
          <h2>Paiement</h2>
          <p>Les paiements par carte sont traités par Stripe.</p>
        </>
      )}
    </LegalPage>
  );
}
