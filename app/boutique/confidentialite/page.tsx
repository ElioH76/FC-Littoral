import type { Metadata } from "next";

import { Info, LegalPage } from "@/components/boutique/precommande/LegalPage";

export const metadata: Metadata = { title: "Politique de confidentialité" };

/** Trame à faire relire par Lemnos avant toute vente réelle. */
export default function PrivacyPage() {
  return (
    <LegalPage title="Confidentialité">
      {(s) => (
        <>
          <h2>Responsable</h2>
          <p>
            {s.legal.sellerName}, vendeur de la boutique, est responsable de vos données. Adresse :{" "}
            <Info value={s.legal.address} label="Adresse" />. Contact :{" "}
            <Info value={s.legal.email || s.contactEmail} label="E-mail" />.
          </p>
          <h2>Données utilisées</h2>
          <ul>
            <li>Nom, prénom, e-mail et téléphone, pour confirmer et remettre la commande.</li>
            <li>Adresse postale, uniquement si vous choisissez la livraison à domicile.</li>
            <li>Contenu de la commande, dont le nom et le numéro à floquer, montant et suivi.</li>
            <li>E-mails envoyés au sujet de la commande et demandes de rétractation.</li>
            <li>
              Empreinte de l&apos;adresse IP, seulement en cas d&apos;essai de connexion à
              l&apos;espace d&apos;administration, pour bloquer les tentatives abusives.
            </li>
          </ul>
          <p>
            Vos données bancaires sont saisies chez Stripe. Elles ne sont ni vues ni enregistrées
            par ce site. Sans les informations obligatoires du formulaire, la commande ne peut pas
            être traitée.
          </p>
          <h2>Pourquoi et combien de temps</h2>
          <ul>
            <li>
              Préparer, remettre et suivre votre commande : nécessaire à l&apos;exécution du contrat.
            </li>
            <li>
              Tenir la comptabilité : obligation légale, qui impose de garder les pièces 10 ans.
            </li>
          </ul>
          <p>
            Une fois la commande terminée, vous pouvez demander l&apos;effacement de vos données dans
            la boutique. Seules restent alors celles que la loi oblige à garder. Vos données ne sont
            jamais vendues et ne servent à aucune publicité.
          </p>
          <h2>Destinataires</h2>
          <ul>
            <li>
              {s.legal.sellerName} et les administrateurs de la boutique, dont les personnes du club
              chargées de remettre les commandes.
            </li>
            <li>Stripe pour le paiement et Resend pour l&apos;envoi des e-mails.</li>
            <li>Vercel et Neon pour l&apos;hébergement du site et de la base de données.</li>
          </ul>
          <p>
            Le fournisseur ne reçoit que les produits, tailles, flocages et quantités, sans vos
            coordonnées. Certains prestataires peuvent traiter des données hors de
            l&apos;Union européenne, avec les garanties prévues par le RGPD.
          </p>
          <h2>Vos droits</h2>
          <p>
            Vous pouvez demander l&apos;accès à vos données, leur correction, leur effacement, leur
            transfert ou la limitation de leur utilisation, et vous y opposer dans les cas prévus par
            la loi. Écrivez au contact ci-dessus. Une réponse vous est donnée dans le mois. En cas de
            désaccord, vous pouvez saisir la <a href="https://www.cnil.fr">CNIL</a>.
          </p>
          <h2>Stockage dans votre navigateur</h2>
          <p>
            Le panier est enregistré sur votre appareil. Vous pouvez le vider à tout
            moment. La boutique n&apos;utilise ni cookie publicitaire ni outil de mesure d&apos;audience.
          </p>
        </>
      )}
    </LegalPage>
  );
}
