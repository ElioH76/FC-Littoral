import type { Metadata } from "next";
import Link from "next/link";

import { Info, LegalPage } from "@/components/boutique/precommande/LegalPage";
import { GARANTIE_LEGALE } from "@/data/textes-legaux";
import { DELIVERY_LATER, PICKUP_LATER, formatCents, formatDateTime } from "@/lib/store/format";

export const metadata: Metadata = { title: "Conditions générales de vente" };
export const revalidate = 3600;

/** À faire relire par Lemnos avant toute vente réelle. */
export default function TermsPage() {
  return (
    <LegalPage title="Conditions générales de vente">
      {(s, products) => {
        const plain = products.some((p) => !p.personalization);
        const email = <Info value={s.legal.email || s.contactEmail} label="E-mail" />;
        return (
          <>
            <p>
              Ces conditions s&apos;appliquent à toutes les commandes passées par un particulier sur
              cette boutique. Vous les acceptez avant de payer.
            </p>
            <h2>1. Vendeur</h2>
            <p>
              Les ventes sont conclues avec <strong>{s.legal.sellerName}</strong>, et non avec le FC
              Littoral. Ses coordonnées complètes figurent dans les{" "}
              <Link href="/boutique/mentions-legales">mentions légales</Link>.
            </p>
            <h2>2. Articles</h2>
            <p>
              Les caractéristiques, tailles et options de chaque article sont décrites sur sa fiche.
              Les visuels, y compris l&apos;aperçu du flocage, donnent une idée du rendu : les
              couleurs et le placement peuvent légèrement varier.
            </p>
            <h2>3. Précommandes</h2>
            <p>
              Les articles sont commandés au fournisseur après la clôture des ventes.
              {s.closesAt && ` La clôture est prévue le ${formatDateTime(s.closesAt)} (heure de Paris).`}{" "}
              Ensuite, aucune nouvelle commande n&apos;est acceptée. Un paiement ouvert juste avant
              la clôture peut être terminé dans la demi-heure qui suit.
            </p>
            {s.minimumQuantity > 0 && (
              <p>
                Les maillots ne sont fabriqués que si au moins {s.minimumQuantity} sont commandés,
                tous modèles confondus, à la clôture des ventes. Si ce minimum n&apos;est pas
                atteint, les commandes sont annulées et intégralement remboursées, livraison
                comprise, sur la carte utilisée pour le paiement. Vous en êtes prévenu par e-mail.
              </p>
            )}
            <h2>4. Commande</h2>
            <p>
              Vous choisissez vos articles, vérifiez votre panier, indiquez vos coordonnées, puis
              payez. La commande est enregistrée quand le paiement est confirmé. Un e-mail
              récapitulatif vous est alors envoyé.
            </p>
            <p>
              Chaque maillot est floqué au dos avec un nom, un numéro ou les deux, à votre choix.
              Vérifiez bien la taille, le nom et le numéro : ils sont reproduits tels que vous les
              avez saisis. Avant l&apos;envoi de la commande au fournisseur, vous pouvez demander au
              vendeur de corriger une taille, un flocage ou vos coordonnées. Le vendeur peut refuser
              un flocage injurieux ou contraire à la loi. La commande est alors remboursée.
            </p>
            <h2>5. Prix et paiement</h2>
            <p>
              Les prix sont en euros et correspondent au montant total à payer, hors frais de
              livraison éventuels affichés avant le paiement.
              {s.legal.vat && <> Régime de TVA du vendeur : {s.legal.vat}.</>}
            </p>
            <p>
              Le paiement se fait par carte, en une fois, à la commande. Il est traité par Stripe.
              Le vendeur n&apos;a jamais accès à votre numéro de carte.
            </p>
            <h2>6. Livraison et retrait</h2>
            <ul>
              {s.pickupEnabled && (
                <li>
                  Retrait au club, gratuit : {s.pickupDetails || PICKUP_LATER}
                </li>
              )}
              {s.shippingEnabled && s.shippingFeeCents != null && (
                <li>Livraison à domicile, en France : {formatCents(s.shippingFeeCents)}.</li>
              )}
              <li>{s.deliveryEstimate || DELIVERY_LATER}</li>
            </ul>
            <p>
              Il s&apos;agit d&apos;une précommande : la fabrication ne commence qu&apos;après la
              clôture des ventes. La remise a donc lieu plus de 30 jours après votre commande, ce que
              vous acceptez en la passant.
            </p>
            <p>
              Vous êtes prévenu par e-mail à chaque étape : fabrication, expédition, puis arrivée au
              stade en cas de retrait.
            </p>
            <p>
              En cas de retard, vous pouvez demander au vendeur de livrer dans un délai
              supplémentaire raisonnable. S&apos;il ne le fait pas, vous pouvez annuler la commande
              par écrit. Vous êtes alors remboursé en totalité dans les 14 jours.
            </p>
            <h2 id="retractation" className="scroll-mt-44">{plain ? "7. Retours et droit de rétractation" : "7. Retours"}</h2>
            <p>
              <strong>Erreur de notre part.</strong> Mauvaise taille envoyée, flocage différent de
              votre commande, article abîmé ou défectueux : vous êtes remboursé intégralement, ou
              l&apos;article est remplacé si vous le préférez, sans aucun frais. Écrivez à {email}{" "}
              avec votre numéro de commande et une photo.
            </p>
            <p>
              <strong>Articles personnalisés.</strong> Un article floqué avec un nom ou un numéro
              est fabriqué selon votre demande. Il n&apos;est ni repris, ni échangé, ni remboursé, même
              en cas d&apos;erreur de taille ou de saisie de votre part : le droit de rétractation ne
              s&apos;applique pas (article L221-28 du Code de la consommation). Seules exceptions : une
              erreur de notre part ou un défaut.
            </p>
            {plain && (
              <>
                <p>
                  <strong>Articles sans flocage.</strong> Vous pouvez changer d&apos;avis sans donner de
                  raison, dès la commande et jusqu&apos;à 14 jours après réception. Pour cela, au choix :
                </p>
                <ul>
                  <li>
                    déclarez-le en ligne :{" "}
                    <Link href="/boutique/retractation">renoncer au contrat ici</Link>. Un accusé de
                    réception daté vous est envoyé par e-mail ;
                  </li>
                  <li>
                    écrivez au vendeur à {email}, avec ou sans le formulaire ci-dessous.
                  </li>
                </ul>
                <p>
                  Si vous avez déjà reçu l&apos;article, renvoyez-le ou rendez-le dans les 14 jours qui
                  suivent votre déclaration. Les frais de renvoi sont à votre charge. Vous pouvez
                  l&apos;essayer, mais pas l&apos;utiliser : une usure peut réduire le remboursement.
                </p>
                <p>
                  Le vendeur vous rembourse dans les 14 jours qui suivent votre déclaration, frais de
                  livraison standard compris, sur la carte utilisée pour payer. Il peut attendre
                  d&apos;avoir reçu l&apos;article ou la preuve de son envoi.
                </p>
                <div className="border border-white/20 p-5">
                  <p><strong>Modèle de formulaire de rétractation</strong></p>
                  <p className="mt-2">
                    (Veuillez compléter et renvoyer le présent formulaire uniquement si vous souhaitez
                    vous rétracter du contrat.)
                  </p>
                  <p className="mt-3">
                    À l&apos;attention de {s.legal.sellerName},{" "}
                    <Info value={s.legal.address} label="Adresse" />, {email} :
                  </p>
                  <p className="mt-3">
                    Je vous notifie par la présente ma rétractation du contrat portant sur la vente du
                    bien ci-dessous :
                  </p>
                  <ul>
                    <li>Commandé le / reçu le :</li>
                    <li>Numéro de commande :</li>
                    <li>Nom du consommateur :</li>
                    <li>Adresse du consommateur :</li>
                    <li>Signature du consommateur (uniquement en cas d&apos;envoi sur papier) :</li>
                    <li>Date :</li>
                  </ul>
                </div>
              </>
            )}
            <h2>8. Garanties légales</h2>
            <p>
              Tous les articles, personnalisés ou non, sont garantis. En cas de défaut ou
              d&apos;erreur, écrivez au vendeur : {email}.
            </p>
            {/* Encadré réglementaire : texte à ne pas reformuler. */}
            <div className="space-y-3 border border-white/20 p-5 text-sm">
              {GARANTIE_LEGALE.map((p) => (
                <p key={p.slice(0, 60)} className="whitespace-pre-line">{p}</p>
              ))}
            </div>
            <h2>9. Données personnelles</h2>
            <p>
              Vos données servent à gérer votre commande. Tout est détaillé dans la{" "}
              <Link href="/boutique/confidentialite">politique de confidentialité</Link>.
            </p>
            <h2>10. Réclamations et médiation</h2>
            <p>Écrivez d&apos;abord au vendeur : {email}.</p>
            <p>
              Conformément aux articles L. 611-1, R. 612-1 et suivants du Code de la consommation, si
              votre réclamation écrite n&apos;a pas obtenu satisfaction ou de réponse dans un délai de
              deux mois, vous pouvez la soumettre gratuitement au médiateur de la consommation. Il
              doit être saisi au plus tard un an après votre réclamation initiale.
            </p>
            <p>
              Le médiateur peut être saisi en ligne ou par courrier :<br />
              <Info value={s.legal.mediator} label="Médiateur" />
            </p>
            <h2>11. Droit applicable</h2>
            <p>
              Ces conditions sont soumises au droit français. En cas de litige, les tribunaux
              compétents sont ceux prévus par la loi.
            </p>
          </>
        );
      }}
    </LegalPage>
  );
}
