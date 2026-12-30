# Rapport de tests, 30 décembre 2026

`npm run test:boutique` : **30 tests réussis sur 30** avec la base embarquée. Les 19
premiers étaient aussi passés sur un vrai serveur PostgreSQL ; les 11 derniers
(modifications, reprise de remboursement, minimum de 20, étapes et e-mails, rétractation,
pages légales, mode réel) n'y ont pas été rejoués. Le site est réel ; Stripe et le service
d'e-mails sont remplacés par des serveurs locaux, et les webhooks sont signés
comme ceux de Stripe.

| # | Scénario demandé | Résultat |
|---|---|---|
| 1 | Maillot payé, confirmé par webhook seulement | Réussi |
| 2 | Paiement refusé | Réussi, sur la vraie page Stripe de test : message clair, puis nouvel essai accepté |
| 3 | Paiement annulé, puis expiré | Réussi |
| 4 | Panier avec plusieurs produits | Réussi |
| 5 | Plusieurs tailles d'un même produit | Réussi |
| 6 | Webhook reçu plusieurs fois, y compris en parallèle | Réussi |
| 7 | Remboursement total | Réussi |
| 8 | Remboursement partiel | Réussi |
| 9 | Commande après fermeture | Réussi |
| 10 | Calcul des commissions | Réussi |
| 11 | Exports fournisseur Excel et CSV | Réussi, fichiers relus avec openpyxl |
| 12 | E-mails client et administrateur | Réussi avec un faux service d'envoi |

Contrôles ajoutés : double clic sur « commander », coupure de Stripe pendant un
remboursement, prix falsifié, quantités limitées sous commandes simultanées, frais
de livraison, accès admin sans connexion, signature de webhook fausse, clé Stripe
réelle refusée, effacement des données client, flocage (nom trop long, numéro à
3 chiffres ou non numérique refusés par le serveur).

Ajoutés avec le minimum de 20 maillots : modification d'un article (échange, partie
des exemplaires, stock limité, commande expédiée refusée), changement de
coordonnées, un seul e-mail par remboursement, reprise d'une demande jamais reçue
par Stripe, remboursement de toutes les commandes (coupure de Stripe, double
lancement, paiement encore ouvert, commande déjà expédiée épargnée).

Ajouté avec les e-mails de suivi : un seul message par étape et par commande, même en
double clic ou après un retour en arrière, panne du service d'envoi puis relance,
production refusée tant que la boutique est ouverte, mise à niveau d'une base existante.

Vérifié à la main : compilation de production avec base, sans base (l'ancienne
boutique s'affiche) et avec une base vide ; mise en cache et actualisation après
une modification ; parcours d'achat sur mobile ; absence de débordement à 320, 375
et 768 px ; pages d'admin sur ordinateur.

## Défauts trouvés et corrigés pendant les tests

- Deux webhooks simultanés envoyaient deux fois l'e-mail de confirmation.
- Après l'initialisation, la boutique pouvait rester « indisponible » une heure.
- Une panne brève de la base pouvait être gardée en cache une heure.
- Affichage : badge sur les maillots, fiche produit sur tablette, formulaire de
  remboursement.

## Essai avec le vrai Stripe de test (compte Lemnos, 29 décembre 2026)

Commande FCL-1001, deux maillots à 45 €, sur ordinateur :

- carte 4000 0000 0000 0002 : refusée, commande non validée ;
- carte 4242 4242 4242 4242 : 90 € payés, commande confirmée par l'événement Stripe ;
- commission du club : 10 € ;
- remboursement d'un maillot depuis l'admin : 45 € rendus, commission ramenée à 5 €.

Les événements étaient transmis par `npm run stripe:ecoute`.

Sur le site de dev (Vercel et Neon), même jour : maillot extérieur floqué, carte
4000 0027 6000 3184 avec 3D Secure validé, 45 € payés. Stripe a appelé le webhook
en ligne et la commande est passée « payée ». Commande envoyée directement au
serveur, sans remplir le formulaire en ligne.

## Non testé

- 3D Secure refusé et litiges sur le vrai Stripe de test.
- Un remboursement depuis l'admin en ligne.
- L'envoi de photos vers Vercel Blob.
- Les e-mails de production, d'expédition, de retrait et d'annulation avec le vrai
  Resend. Celui de paiement accepté est bien arrivé dans une vraie boîte mail.
- L'accusé de rétractation avec le vrai Resend.

## Mode réel (faux Stripe local, aucun vrai paiement)

| Situation | Résultat vérifié |
|---|---|
| Clé réelle sur le site de dev, même avec `STORE_PAYMENTS=live` | Paiement refusé |
| Site public sans `STORE_PAYMENTS=live` | Ancienne boutique affichée, admin utilisable |
| Mode réel avec une clé de test ou sans secret de webhook | Paiement refusé |
| Mode réel complet | Commande réelle, événement de test refusé, e-mails sans mention « TEST » |

Jamais essayé : un paiement réel. Il se fera à l'ouverture, avec l'accord du vendeur.
