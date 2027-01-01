# Boutique de précommande FC Littoral x Lemnos

La page `/boutique` vend le catalogue du club pendant une période limitée, avec
paiement par carte. Lemnos vend et encaisse sur son compte Stripe ; le site
calcule la commission due au FC Littoral. L'administration est dans
`/admin/boutique`, avec le mot de passe admin habituel.

**La boutique est en mode TEST par défaut.** Le site de dev et le local refusent
toute clé Stripe réelle. Le site public ne peut encaisser qu'avec l'interrupteur
décrit au chapitre 8, à poser à la main le jour de l'ouverture.

## 1. Essayer en local

```powershell
npm install
npm run dev
```

La base se crée seule dans `.data/` (aucune installation). Le mot de passe admin
local est dans `.env.development`. Sans clé Stripe, tout fonctionne sauf
l'ouverture du paiement. Pour repartir de zéro, supprimer `.data/`.

## 2. Mettre en ligne la version de test

Tout se règle dans Vercel pour l'environnement **Preview** seulement : le site
public garde ainsi l'ancienne boutique.

1. **Base** : créer un projet gratuit sur neon.tech (région Europe), copier l'URL
   « pooled » dans `DATABASE_URL`.
2. **Variables** : renseigner celles du tableau ci-dessous.
3. **Déployer** la branche `feature/boutique-precommande`.
4. Ouvrir `/admin/boutique` sur l'adresse de prévisualisation et cliquer sur le
   bouton d'initialisation : tables et catalogue sont créés.
5. Remplir **Paramètres** (la liste « À compléter » du tableau de bord aide).

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | oui | Base Postgres. Absente : ancienne boutique affichée |
| `STRIPE_SECRET_KEY` | oui | Clé secrète de TEST (`sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | oui | Secret du webhook (`whsec_...`) |
| `ADMIN_PASSWORD` | oui | Donne accès aux coordonnées des clients : long, unique, jamais réutilisé. 8 essais ratés par quart d'heure. Le changer (puis redéployer) déconnecte tout le monde |
| `RESEND_API_KEY` | non | Envoi des e-mails. Absente : e-mails simulés |
| `STORE_EMAIL_FROM` | non | Expéditeur, sur un domaine vérifié chez Resend |
| `BLOB_READ_WRITE_TOKEN` | non | Déjà utilisée : envoi des photos |
| `STORE_PAYMENTS` | non | `live` = paiements réels, site public seulement (chapitre 8) |
| `STORE_BASE_URL` | non | Adresse publique, si la détection ne convient pas |
| `STORE_DISABLED` | non | `1` = retour à l'ancienne boutique |

`STRIPE_MOCK_PORT`, `RESEND_MOCK_URL`, `STORE_LOCAL_DB_DIR` et
`STORE_DB_POOL_MAX` ne servent qu'aux tests et au réglage fin.

## 3. Configurer Stripe (mode test)

1. Dans le compte Stripe de Lemnos, activer le **mode test** et copier la clé
   secrète de test dans `STRIPE_SECRET_KEY`.
2. Créer un webhook vers `https://ADRESSE/api/stripe/webhook` avec ces événements :
   - `checkout.session.completed`, `checkout.session.expired`
   - `charge.refunded`, `refund.updated`, `refund.failed`
   - `charge.dispute.created`, `charge.dispute.closed`
3. Copier son secret de signature dans `STRIPE_WEBHOOK_SECRET`, puis redéployer.

**Prévisualisation Vercel protégée** : si l'adresse demande une connexion Vercel,
Stripe est bloqué et les commandes restent « en attente ». Soit désactiver cette
protection, soit créer un « Protection Bypass for Automation » dans Vercel et
ajouter `?x-vercel-protection-bypass=SECRET` à l'adresse du webhook.

**Tester en local** : mettre la clé `sk_test_` et un secret `whsec_` au choix dans
`.env.local`, lancer la boutique, puis dans un autre terminal (rien à installer) :

```powershell
npm run stripe:ecoute -- 3000
```

Le nombre est le port de la boutique (3100 par défaut). Ce script remplace
`stripe listen` : il récupère les vrais événements de test et les remet au webhook.

**Compte Lemnos, site du club** : c'est prévu. Les événements d'autres ventes du
même compte sont ignorés. Avant le passage en réel, Lemnos doit déclarer à Stripe
l'adresse de la boutique et choisir un libellé de relevé bancaire reconnaissable.

### Cartes de test

Date future et CVC quelconques. Ne jamais utiliser une vraie carte.

| Carte | Résultat |
|---|---|
| 4242 4242 4242 4242 | Paiement réussi |
| 4000 0000 0000 0002 | Carte refusée |
| 4000 0000 0000 9995 | Fonds insuffisants |

3D Secure et litiges : voir <https://docs.stripe.com/testing>.

## 4. Règles à connaître

- **Paiement** : une commande n'est payée qu'après le webhook signé de Stripe,
  avec contrôle du montant. La page de retour ne valide rien.
- **Catalogue** : au départ, les deux maillots 2026/2027 (domicile et extérieur).
  Ce catalogue initial est dans `data/precommande.ts` ; ensuite tout se modifie
  dans l'admin.
- **Flocage** : nom (15 caractères) et numéro (2 chiffres), au moins un des deux. L'export
  fournisseur est en anglais : l'Excel a un récapitulatif puis une feuille par maillot, avec ses
  photos (`data/fournisseur/`) et chaque flocage ; le CSV a les mêmes lignes, sans photo.
- **Maillots hors boutique** (admin, Commandes) : ajoutés à la main, ils partent dans l'export
  fournisseur sans compter dans les ventes, les commissions, le minimum ni les quantités limitées.
- **Aperçu en direct** : le nom et le numéro saisis s'affichent sur la photo de dos.
  Il est réglé dans `data/flocage.ts` pour les deux photos de dos actuelles. Si une
  photo de dos est remplacée dans l'admin, la vente continue sans aperçu, jusqu'à
  l'ajout de la nouvelle photo (et de sa version sans texte) dans ce fichier.
- **Prix** : toujours relus en base. Si un prix change, le client est prévenu.
- **Fermeture** : contrôlée par le serveur. Une page de paiement ouverte juste
  avant l'heure limite reste valable environ 30 minutes (minimum imposé par Stripe).
- **Quantités limitées** : réservées pendant le paiement, rendues s'il expire.
- **Commission** : figée à la commande, par article payé et non remboursé.
  Rembourser un article la réduit ; un geste commercial en montant libre ne la
  change pas ; un litige la suspend. « À définir » compte 0 €.
- **Remboursement partiel fait dans Stripe** : le site ne sait pas quel article
  est concerné, la commission ne bouge pas et la commande le signale. Rembourser
  de préférence depuis l'admin.
- **Reversements** : saisis à la main après le virement. Le site ne vire rien.
- **Données client** : effaçables depuis la fiche commande une fois terminée.
  Aucune donnée de carte n'est reçue ni stockée.

## 5. Minimum de vente, modifications et remboursements

**Minimum de 20 maillots.** Tous modèles confondus, payés et non remboursés.
Réglable dans **Paramètres** (0 = pas de minimum). Annoncé aux clients en une phrase
avant le paiement et dans l'e-mail de confirmation, jusqu'à ce qu'il soit atteint, et
dans les CGV. À la fermeture, le
tableau de bord propose :

- minimum atteint : envoyer l'export fournisseur ;
- minimum non atteint : prolonger la vente, ou **rembourser toutes les commandes**.

Rien n'est remboursé automatiquement. Le remboursement groupé demande de fermer la
boutique et de taper « REMBOURSER ». Il avance par lots : garder la page ouverte.
Interrompu, il se relance sans rembourser deux fois. Les commandes expédiées,
remises ou en litige ne sont pas touchées.

**Sur la fiche d'une commande payée et non expédiée :**

| Besoin | Action |
|---|---|
| Changer taille, flocage ou modèle au même prix | « Modifier » sous l'article, pour tout ou partie des exemplaires |
| Corriger nom, e-mail, téléphone, adresse | « Modifier les coordonnées » |
| Retirer un article | « Rembourser », une partie seulement, puis la quantité |
| Rembourser la livraison ou faire un geste | « Rembourser », montant libre |
| Tout annuler | « Rembourser », tout ce qui reste |
| Ajouter un article | Le client passe une nouvelle commande : il faut un nouveau paiement |

Le client reçoit un e-mail à chaque remboursement, et après une modification si la
case est cochée. Si Stripe ne répond pas, « Synchroniser avec Stripe » reprend la
demande sans doublon.

**Attention à l'argent disponible.** Stripe rembourse avec le solde du compte et ne
rend pas ses frais de paiement. Lemnos doit garder l'argent sur Stripe jusqu'à la
décision : passer les virements automatiques vers la banque en **manuel** avant
l'ouverture.

### E-mails aux clients

| Moment | Objet | Déclencheur |
|---|---|---|
| Paiement accepté | Paiement accepté : commande validée | Automatique, à la confirmation de Stripe |
| Production | En cours de production | Bouton « Lancer la production », boutique fermée |
| Expédition | Commande expédiée | Bouton « Marquer expédiées » |
| Arrivée | À récupérer au stade | Bouton « Prévenir du retrait » |
| Pas assez de ventes | Commande annulée : remboursement | « Rembourser toutes les commandes » |

Les boutons sont dans **Tableau de bord**, « Suivi et e-mails aux clients » : ils font
avancer toutes les commandes concernées. Une commande peut avancer seule depuis sa
fiche. Chaque étape n'est annoncée qu'une fois par client. Les envois en échec sont
comptés sur le tableau de bord, avec un bouton pour les relancer.

**Envoi réel.** Sans `RESEND_API_KEY` et `STORE_EMAIL_FROM`, les messages sont simulés
et lisibles dans la fiche commande. Le domaine de l'expéditeur doit être vérifié chez
Resend par des enregistrements DNS. L'offre gratuite est limitée à 100 e-mails par
jour : au-delà, relancer le lendemain.

### Pages légales et rétractation

Les coordonnées du vendeur se saisissent dans **Paramètres** et s'affichent aussitôt
dans les CGV, la confidentialité et les mentions légales. Un champ vide y apparaît
« à compléter ». Ne pas les écrire dans le code : le dépôt est public.

`/boutique/retractation` permet de renoncer à un achat en ligne, en deux étapes, pour
les articles sans flocage. Le client reçoit un accusé de réception daté et le vendeur
une alerte. Rien n'est remboursé automatiquement : le faire depuis la fiche commande.

`data/textes-legaux.ts` contient l'encadré réglementaire sur les garanties. Il a été
comparé à la copie publiée par un vendeur, pas à Légifrance, qui refuse la lecture
automatique. Même réserve pour le formulaire type de rétractation des CGV.

## 6. Ressources Vercel

Pages publiques en cache, régénérées à chaque modification dans l'admin ou au plus
une fois par heure. Pas de tâche planifiée. Les fonctions ne tournent que pour les
commandes, les webhooks et l'admin.

## 7. Avant d'ouvrir de vraies ventes

- [ ] Compléter les informations légales de Lemnos, et faire relire CGV et
      politique de confidentialité (ce sont des projets de texte).
- [ ] Recontrôler sur Légifrance l'annexe de l'article D211-2 (garanties) et celle de
      l'article R221-1 (formulaire de rétractation).
- [ ] Adhérer à un médiateur de la consommation et indiquer ses coordonnées.
- [ ] Confirmer retrait, livraison, frais et délais avec le fournisseur.
- [x] Virements Stripe en manuel : choisi à l'activation du compte (30/12/2026).
- [x] Tailles : tableau du fournisseur dans `data/tailles.ts`, valable pour les deux maillots.
- [x] Minimum de 20 : au total, tous modèles confondus.
- [ ] Délai de remise : estimation de 45 jours après l'expédition, sans date (choix du vendeur).
      À préciser dès que le fournisseur donne une date : sans délai précis, la loi retient 30 jours.
- [ ] Renseigner lieu et horaires de retrait avant de cliquer sur « Prévenir du retrait ».
- [ ] Confirmer la limite de 15 lettres du flocage.
- [ ] Tester avec de vraies clés de TEST Stripe, dont une carte refusée.
- [ ] Vérifier l'offre Vercel : l'offre gratuite Hobby est réservée à un usage
      personnel ou non commercial.
- [ ] Décider explicitement du passage en paiement réel, puis suivre le chapitre 8.

## 8. Passer en paiements réels

| Site public | Ce que voient les visiteurs | Paiement |
|---|---|---|
| Sans `DATABASE_URL` | Ancienne boutique | Aucun |
| Avec `DATABASE_URL`, sans `STORE_PAYMENTS` | Ancienne boutique ; l'admin est prêt à remplir | Refusé |
| Avec `STORE_PAYMENTS=live` | Nouvelle boutique | Réel, si la clé et le webhook sont en place |

Garde-fous : seul le mot exact `live` compte, et seulement sur le site public. Une clé
de test, un événement de test ou un secret de webhook absent bloquent la vente.

**Préparer, sans rien ouvrir.** Toutes les variables vont dans l'environnement
**Production** de Vercel, jamais dans Preview.

1. Créer une base **neuve** pour le site public, puis `DATABASE_URL`. Ne pas reprendre
   celle du site de dev, qui contient des commandes de test.
2. Ajouter `RESEND_API_KEY` et `STORE_EMAIL_FROM`.
3. Fusionner la branche dans `main` : les visiteurs voient toujours l'ancienne boutique.
4. Dans `/admin/boutique` du site public : initialiser, remplir **Paramètres**, vérifier
   les produits, les tailles et les dates.
5. Dans Stripe, compte réel : créer le webhook vers
   `https://www.fc-littoral.fr/api/stripe/webhook` avec les événements du chapitre 3,
   puis `STRIPE_WEBHOOK_SECRET`.
6. Ajouter la clé secrète réelle dans `STRIPE_SECRET_KEY`. Ne jamais l'écrire dans un
   fichier du projet ni dans une conversation.

**Ouvrir.**

7. Ajouter `STORE_PAYMENTS` = `live`, puis redéployer. Le bandeau de test disparaît et le
   tableau de bord affiche « Paiements réels activés ».
8. Avant la date d'ouverture, `/boutique` affiche un écran d'attente avec compte à
   rebours : la collection est cachée et rien ne peut être acheté. La boutique apparaît
   seule à l'heure dite (heure du serveur). Un administrateur connecté y a déjà accès et
   peut commander, pour un essai réel ; sa commande compte comme les autres.
9. À l'ouverture, passer une vraie commande, vérifier l'e-mail et la commande dans
   l'admin, puis la rembourser. Stripe garde ses frais.

**Revenir en arrière.** Pour arrêter les ventes : **Paramètres**, fermeture forcée. Ne pas
retirer `STORE_PAYMENTS` tant que des commandes réelles sont en cours : les clients
perdraient l'accès à leur commande et les remboursements depuis l'admin seraient bloqués.

## 9. Tests automatiques

```powershell
npm run test:boutique
```

Lance le site avec une base jetable, un faux Stripe et un faux service d'e-mails.
Rien ne sort de la machine. Pour éprouver la concurrence réelle, fournir une base
Postgres **vide** et jetable dans `TEST_DATABASE_URL`.
Résultats : [TESTS-PRECOMMANDE.md](TESTS-PRECOMMANDE.md).
