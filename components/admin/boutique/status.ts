import type { DeliveryStatus, PaymentStatus, PrepStatus } from "@/lib/store/types";

type Tone = "good" | "wait" | "bad" | "idle";

export const PAYMENT_TONES: Record<PaymentStatus, Tone> = {
  paid: "good",
  pending: "wait",
  partially_refunded: "wait",
  refunded: "idle",
  disputed: "bad",
  expired: "idle",
  cancelled: "idle",
};
export const PREP_TONES: Record<PrepStatus, Tone> = {
  a_preparer: "wait",
  en_preparation: "wait",
  prete: "good",
};
export const DELIVERY_TONES: Record<DeliveryStatus, Tone> = {
  en_attente: "idle",
  expediee: "wait",
  disponible: "wait",
  terminee: "good",
};

/** Libellés du journal des opérations. */
export const AUDIT_LABELS: Record<string, string> = {
  "retractation.demandee": "Rétractation demandée par le client",
  "connexion.echec": "Mot de passe admin refusé",
  "boutique.initialisee": "Boutique initialisée",
  "catalogue.gardiens": "Maillots gardien ajoutés",
  "boutique.etat": "État de la boutique changé",
  "parametres.modifies": "Paramètres modifiés",
  "produit.cree": "Produit créé",
  "produit.modifie": "Produit modifié",
  "produit.supprime": "Produit supprimé",
  "commande.creee": "Commande créée",
  "commande.annulee": "Commande annulée avant paiement",
  "commande.modifiee": "Article modifié",
  "commande.contact": "Coordonnées modifiées",
  "campagne.annulee": "Remboursement de toutes les commandes lancé",
  "commande.suivi": "Suivi mis à jour",
  "etape.production": "Mise en production",
  "etape.expedition": "Commande expédiée",
  "etape.retrait": "Commande arrivée au stade",
  "commande.anonymisee": "Données client effacées",
  "commande.supprimee": "Commande remboursée supprimée",
  "horsboutique.ajoute": "Maillot hors boutique ajouté",
  "horsboutique.retire": "Maillot hors boutique retiré",
  "paiement.confirme": "Paiement confirmé par Stripe",
  "paiement.expire": "Paiement expiré",
  "remboursement.demande": "Remboursement demandé",
  "remboursement.refuse": "Remboursement refusé par Stripe",
  "remboursement.importe": "Remboursement importé de Stripe",
  "charge.refunded": "Remboursement notifié par Stripe",
  "refund.updated": "Remboursement mis à jour par Stripe",
  "refund.failed": "Remboursement échoué chez Stripe",
  "charge.dispute.created": "Litige ouvert",
  "charge.dispute.closed": "Litige clos",
  "emails.relances": "E-mails renvoyés",
  "reversement.enregistre": "Reversement enregistré",
  "reversement.annule": "Reversement annulé",
  "anomalie.commande_inconnue": "Anomalie : paiement sans commande",
  "anomalie.double_paiement": "Anomalie : double paiement à rembourser",
  "anomalie.paiement_incoherent": "Anomalie : montant incohérent",
  export: "Export téléchargé",
};
export const ACTOR_LABELS: Record<string, string> = {
  admin: "Admin",
  client: "Client",
  stripe: "Stripe",
  systeme: "Système",
};
