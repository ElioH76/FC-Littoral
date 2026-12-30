import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CopyButton } from "@/components/boutique/precommande/CopyButton";
import { StoreShell } from "@/components/boutique/precommande/StoreShell";
import { Button } from "@/components/ui/button";
import { storeEnabled } from "@/lib/store/db";
import { STORE_MODE } from "@/lib/store/stripe";

export const metadata: Metadata = { title: "Fiche de test", robots: { index: false, follow: false } };

/** Cartes fictives publiées par Stripe : elles ne marchent qu'en mode test. */
const CARDS = [
  { number: "4242 4242 4242 4242", result: "Paiement accepté", detail: "La commande est validée et l'e-mail part." },
  { number: "4000 0000 0000 0002", result: "Carte refusée", detail: "Tu dois voir un message d'erreur clair." },
  { number: "4000 0000 0000 9995", result: "Fonds insuffisants", detail: "Même chose, avec un autre message." },
  { number: "4000 0027 6000 3184", result: "Validation par la banque", detail: "Une fausse page de banque s'ouvre : accepte, puis refuse." },
];

const QUESTIONS = [
  "Téléphone ou ordinateur, et quel navigateur ?",
  "As-tu réussi à commander sans aide ? Où as-tu hésité ?",
  "Le choix de la taille est-il clair, surtout pour un enfant ?",
  "L'aperçu du nom et du numéro sur le maillot fonctionne-t-il bien ?",
  "As-tu compris qu'il faut 20 maillots vendus pour lancer la fabrication ?",
  "As-tu reçu l'e-mail ? Était-il dans les indésirables ?",
  "Un bug, une faute ou un affichage bizarre ? (capture d'écran bienvenue)",
  "Qu'est-ce qui t'empêcherait d'acheter pour de vrai ?",
];

/** Fiche pour les testeurs du site de dev. N'existe pas quand les paiements sont réels. */
export default function TestSheetPage() {
  if (!storeEnabled() || STORE_MODE !== "test") notFound();
  return (
    <StoreShell
      title="Fiche de test"
      intro="Merci de tester la boutique avant son ouverture. Compte 5 à 10 minutes. Rien n'est débité et aucun maillot ne sera livré."
      back={{ href: "/boutique", label: "Aller à la boutique" }}
    >
      <div className="max-w-2xl space-y-12 text-bone-dim [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-bone [&_strong]:text-bone">
        <section aria-labelledby="regles">
          <h2 id="regles">Avant de commencer</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 leading-relaxed">
            <li>
              <strong>N&apos;utilise jamais ta vraie carte bancaire.</strong> Prends les cartes fictives
              ci-dessous.
            </li>
            <li>
              Mets <strong>ta vraie adresse e-mail</strong> pour recevoir la confirmation. N&apos;en
              invente pas, les messages reviendraient en erreur.
            </li>
            <li>Le nom et le téléphone peuvent être inventés, par exemple 06 00 00 00 00.</li>
            <li>Teste seulement la boutique, pas les autres pages du site.</li>
          </ul>
        </section>

        <section aria-labelledby="cartes">
          <h2 id="cartes">Les cartes fictives</h2>
          <p className="mt-3 leading-relaxed">
            Pour chacune : date <strong>12/34</strong>, code <strong>123</strong>, nom au choix. Copie le
            numéro avant de passer au paiement.
          </p>
          <ul className="mt-5 divide-y divide-white/10 border-y border-white/10">
            {CARDS.map((c) => (
              <li key={c.number} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
                <div className="min-w-0">
                  <p className="font-bold text-bone">{c.result}</p>
                  <p className="mt-1 select-all font-heading text-lg font-bold tabular-nums text-gold-bright">
                    {c.number}
                  </p>
                  <p className="mt-1 text-sm">{c.detail}</p>
                </div>
                <CopyButton text={c.number.replace(/ /g, "")} label="Copier" name={`la carte « ${c.result} »`} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="parcours">
          <h2 id="parcours">Ce que tu peux essayer</h2>
          <ol className="mt-4 list-decimal space-y-2 pl-5 leading-relaxed">
            <li>Choisis un maillot, une taille, un nom et un numéro. Regarde l&apos;aperçu dans le dos.</li>
            <li>Ajoute un deuxième maillot, puis change une quantité ou une taille dans le panier.</li>
            <li>Paie avec la carte acceptée. Vérifie la page de confirmation et ton e-mail. Si un lien
              de l&apos;e-mail demande une connexion, c&apos;est normal sur ce site de test.</li>
            <li>Recommence avec une carte refusée : la commande ne doit pas être validée.</li>
            <li>Va jusqu&apos;au paiement, puis reviens en arrière sans payer.</li>
          </ol>
          <Button asChild className="mt-6 rounded-md">
            <Link href="/boutique">Commencer le test</Link>
          </Button>
        </section>

        <section aria-labelledby="retours">
          <h2 id="retours">Tes retours</h2>
          <p className="mt-3 leading-relaxed">
            Copie ces questions et réponds à la personne qui t&apos;a envoyé le lien. Même deux lignes
            aident.
          </p>
          <ol className="mb-6 mt-4 list-decimal space-y-2 pl-5 leading-relaxed">
            {QUESTIONS.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ol>
          <CopyButton
            text={`Mes retours sur la boutique FC Littoral\n\n${QUESTIONS.map((q, i) => `${i + 1}. ${q}\n→ `).join("\n\n")}`}
            label="Copier les questions"
          />
        </section>
      </div>
    </StoreShell>
  );
}
