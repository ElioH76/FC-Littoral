/** Types de la boutique de précommande (partagés client / serveur). */
import type { ProductCategory } from "@/types";

export const CATEGORIES: ProductCategory[] = ["Maillots", "Textile", "Accessoires"];

/** Libellé de la taille unique quand un article n'est pas décliné. */
export const ONE_SIZE = "Taille unique";

/** Quantité maximale pour une même ligne de panier. */
export const MAX_LINE_QTY = 10;

export interface StoreSize {
  label: string;
  /** Quantité maximale vendable. `null` = illimitée. */
  maxQuantity: number | null;
  /** Reste à vendre. `null` = illimité. */
  remaining: number | null;
}

export interface StoreProduct {
  id: string;
  slug: string;
  reference: string;
  name: string;
  description: string;
  category: ProductCategory;
  priceCents: number;
  images: string[];
  /** Propose le flocage au dos : nom et numéro. */
  personalization: boolean;
  sizes: StoreSize[];
  remaining: number | null;
  sort: number;
}

/** Vue admin : ajoute ce que le public ne doit pas voir. */
export interface AdminProduct extends StoreProduct {
  /** Commission club par article. `null` = pas encore définie (comptée 0 €). */
  commissionCents: number | null;
  maxQuantity: number | null;
  active: boolean;
  soldQuantity: number;
}

export type StoreOverride = "auto" | "open" | "closed";

export interface StoreSettings {
  name: string;
  logoUrl: string;
  bannerUrl: string;
  heroTitle: string;
  heroSubtitle: string;
  /** ISO UTC. `null` = pas de date d'ouverture (ouverte tout de suite). */
  opensAt: string | null;
  closesAt: string | null;
  /** `auto` suit les dates ; `open` / `closed` forcent l'état. */
  override: StoreOverride;
  currency: "EUR";
  /** Maillots à vendre pour lancer la fabrication. 0 = pas de minimum. */
  minimumQuantity: number;
  contactEmail: string;
  contactPhone: string;
  /** Destinataire des notifications de commande. */
  notificationEmail: string;
  pickupEnabled: boolean;
  pickupDetails: string;
  shippingEnabled: boolean;
  /** `null` = frais non définis : la livraison ne peut pas être proposée. */
  shippingFeeCents: number | null;
  deliveryEstimate: string;
  legal: {
    sellerName: string;
    legalForm: string;
    ownerName: string;
    siret: string;
    address: string;
    email: string;
    phone: string;
    vat: string;
    mediator: string;
  };
}

/** Ce que les pages publiques reçoivent (sans e-mail de notification). */
export type PublicSettings = Omit<StoreSettings, "notificationEmail">;

export type PaymentStatus =
  | "pending"
  | "paid"
  | "partially_refunded"
  | "refunded"
  | "disputed"
  | "expired"
  | "cancelled";

export type PrepStatus = "a_preparer" | "en_preparation" | "prete";
export type DeliveryStatus = "en_attente" | "expediee" | "disponible" | "terminee";
/** Étapes annoncées au client par e-mail, dans l'ordre. */
export const STAGES = ["production", "expedition", "retrait"] as const;
export type Stage = (typeof STAGES)[number];
export type DeliveryMode = "pickup" | "shipping";

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: "En attente",
  paid: "Payée",
  partially_refunded: "Remb. partiel",
  refunded: "Remboursée",
  disputed: "Litige",
  expired: "Expirée",
  cancelled: "Annulée",
};

export const PREP_LABELS: Record<PrepStatus, string> = {
  a_preparer: "À préparer",
  en_preparation: "En production",
  prete: "Prête",
};

export const DELIVERY_LABELS: Record<DeliveryStatus, string> = {
  en_attente: "En attente",
  expediee: "Expédiée",
  disponible: "À retirer au stade",
  terminee: "Terminée",
};

export const DELIVERY_MODE_LABELS: Record<DeliveryMode, string> = {
  pickup: "Retrait au club",
  shipping: "Livraison à domicile",
};

/** Longueur maximale du nom floqué. */
export const PRINT_NAME_MAX = 15;

/** Maillot ajouté à la main à la commande fournisseur : ce n'est pas une vente. */
export interface ExtraShirt {
  id: string;
  name: string;
  size: string;
  printName: string;
  printNumber: string;
  quantity: number;
  note: string;
}

export interface Address {
  line1: string;
  line2: string;
  postalCode: string;
  city: string;
}

export interface OrderItem {
  id: string;
  reference: string;
  name: string;
  size: string;
  /** Flocage au dos : nom et numéro (2 chiffres maximum), vides = sans. */
  printName: string;
  printNumber: string;
  quantity: number;
  refundedQuantity: number;
  unitPriceCents: number;
  commissionCents: number;
}

export interface StoreOrder {
  id: string;
  number: string;
  token: string;
  paymentStatus: PaymentStatus;
  prepStatus: PrepStatus;
  deliveryStatus: DeliveryStatus;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  deliveryMode: DeliveryMode;
  address: Address | null;
  itemsCents: number;
  shippingCents: number;
  totalCents: number;
  refundedCents: number;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string;
  items: OrderItem[];
}

/** Ligne de panier (navigateur). Les prix n'y figurent pas : ils viennent du serveur. */
export interface CartLine {
  slug: string;
  size: string;
  /** Flocage au dos : nom et numéro (2 chiffres maximum), vides = sans. */
  printName: string;
  printNumber: string;
  quantity: number;
}
