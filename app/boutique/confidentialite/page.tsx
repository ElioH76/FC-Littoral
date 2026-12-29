import type { Metadata } from "next";

import { Info, LegalPage } from "@/components/boutique/precommande/LegalPage";

export const metadata: Metadata = { title: "Politique de confidentialité" };
export const revalidate = 3600;

/** Trame à faire relire par Lemnos avant toute vente réelle. */
export default function PrivacyPage() {
  return (
    <LegalPage title="Confidentialité">
      {(s) => (
        <>
          <h2>Responsable</h2>
          <p>
            {s.legal.sellerName} traite vos données pour gérer votre commande. Contact :{" "}
            <Info value={s.legal.email || s.contactEmail} label="E-mail" />.
          </p>
          <h2>Données utilisées</h2>
          <ul>
            <li>Nom, prénom, e-mail et téléphone, pour confirmer et remettre la commande.</li>
            <li>Adresse postale, uniquement si vous choisissez la livraison à domicile.</li>
            <li>Contenu, montant et suivi de la commande.</li>
          </ul>
          <p>
            Vos données bancaires sont saisies chez Stripe. Elles ne sont ni vues ni enregistrées
            par ce site.
          </p>
          <h2>Base légale et durée</h2>
          <p>
            Ces données sont nécessaires à l&apos;exécution de la vente, puis au respect des
            obligations comptables, qui imposent de garder les pièces 10 ans. Elles ne servent à
            aucune publicité.
          </p>
          <h2>Destinataires</h2>
          <ul>
            <li>{s.legal.sellerName} et les administrateurs de la boutique.</li>
            <li>Stripe pour le paiement et Resend pour l&apos;envoi des e-mails.</li>
            <li>Vercel et Neon pour l&apos;hébergement du site et de la base de données.</li>
          </ul>
          <p>
            Le fournisseur ne reçoit que les produits, tailles, flocages et quantités, sans vos
            coordonnées. Certains prestataires sont établis hors de l&apos;Union européenne.
          </p>
          <h2>Vos droits</h2>
          <p>
            Vous pouvez demander l&apos;accès, la correction ou l&apos;effacement de vos données en
            écrivant au contact ci-dessus, et saisir la <a href="https://www.cnil.fr">CNIL</a> en
            cas de désaccord.
          </p>
          <h2>Stockage dans votre navigateur</h2>
          <p>
            Le panier est enregistré sur votre appareil. La boutique n&apos;utilise ni cookie
            publicitaire ni outil de mesure d&apos;audience.
          </p>
        </>
      )}
    </LegalPage>
  );
}
