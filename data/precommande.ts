import { shirtSizes } from "@/data/tailles";
import type { ProductCategory } from "@/types";

/**
 * Catalogue de départ de la boutique de précommande FC Littoral x Lemnos.
 * Copié en base à la création de la boutique ; ensuite tout se modifie dans
 * l'admin (/admin/boutique/produits), pas ici.
 */
export interface PreorderSeed {
  slug: string;
  reference: string;
  name: string;
  description: string;
  category: ProductCategory;
  priceCents: number;
  /** Commission FC Littoral par article, en centimes. */
  commissionCents: number;
  images: string[];
  /** Flocage au dos : nom et numéro choisis par le client. */
  personalization: boolean;
  sizes: string[];
}

const SHIRT = {
  category: "Maillots" as const,
  priceCents: 4500,
  commissionCents: 500,
  personalization: true,
  sizes: shirtSizes,
};

export const preorderProducts: PreorderSeed[] = [
  {
    ...SHIRT,
    slug: "maillot-domicile-2026-2027",
    reference: "FCL-DOM-2627",
    name: "Maillot domicile 2026/2027",
    description:
      "Le maillot domicile de la saison, jaune à liserés verts. Manches courtes, écusson du club et logo Lemnos sur la poitrine. Au dos : FC Littoral, votre numéro et votre nom.",
    images: [
      "/boutique/maillot-domicile-2026-2027-face.webp",
      "/boutique/maillot-domicile-2026-2027-dos.webp",
    ],
  },
  {
    ...SHIRT,
    slug: "maillot-exterieur-2026-2027",
    reference: "FCL-EXT-2627",
    name: "Maillot extérieur 2026/2027",
    description:
      "Le maillot extérieur de la saison, noir à motifs gris. Manches longues, col polo à bande blanche, écusson du club et logo Lemnos sur la poitrine. Au dos : FC Littoral, votre numéro et votre nom.",
    images: [
      "/boutique/maillot-exterieur-2026-2027-face.webp",
      "/boutique/maillot-exterieur-2026-2027-dos.webp",
    ],
  },
  {
    ...SHIRT,
    slug: "maillot-gardien-domicile-2026-2027",
    reference: "FCL-GKD-2627",
    name: "Maillot gardien domicile 2026/2027",
    description:
      "Le maillot de gardien domicile de la saison, violet à motif camouflage. Manches longues, écusson du club et logo Lemnos sur la poitrine. Au dos : FC Littoral, votre numéro et votre nom.",
    images: [
      "/boutique/maillot-gardien-violet-2026-2027-face.webp",
      "/boutique/maillot-gardien-violet-2026-2027-dos.webp",
    ],
  },
  {
    ...SHIRT,
    slug: "maillot-gardien-exterieur-2026-2027",
    reference: "FCL-GKE-2627",
    name: "Maillot gardien extérieur 2026/2027",
    description:
      "Le maillot de gardien extérieur de la saison, vert à manches longues et motifs vert foncé. Écusson du club et logo Lemnos sur la poitrine. Au dos : FC Littoral, votre numéro et votre nom.",
    images: [
      "/boutique/maillot-gardien-vert-2026-2027-face.webp",
      "/boutique/maillot-gardien-vert-2026-2027-dos.webp",
    ],
  },
];
