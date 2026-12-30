/**
 * Guide des tailles des maillots, d'après le tableau du fournisseur.
 *
 * Le fournisseur numérote les tailles enfant de 16 à 28. L'âge est une
 * conversion faite à partir de la stature de son tableau ; son numéro reste
 * dans le libellé pour qu'il figure dans l'export de commande.
 */
export interface SizeRow {
  /** Libellé vendu, identique à celui du produit dans l'admin. */
  label: string;
  /** Stature conseillée, en cm. */
  height: string;
  /** Poids conseillé, en kg (adultes : ceux du tableau enfant sont peu réalistes). */
  weight?: string;
  /** Maillot : longueur et largeur de poitrine, en cm. */
  length: number;
  chest: number;
}

export const childSizes: SizeRow[] = [
  { label: "2-3 ans (16)", height: "85-95", length: 46, chest: 32 },
  { label: "4 ans (18)", height: "95-105", length: 50, chest: 34 },
  { label: "5-6 ans (20)", height: "105-115", length: 54, chest: 36 },
  { label: "7-8 ans (22)", height: "115-130", length: 58, chest: 38 },
  { label: "9-10 ans (24)", height: "130-145", length: 61, chest: 40 },
  { label: "11-12 ans (26)", height: "145-155", length: 64, chest: 42 },
  { label: "13-14 ans (28)", height: "155-165", length: 67, chest: 44 },
];

export const adultSizes: SizeRow[] = [
  { label: "S", height: "165-170", weight: "50-60", length: 70, chest: 49 },
  { label: "M", height: "170-175", weight: "60-70", length: 72.5, chest: 51 },
  { label: "L", height: "175-180", weight: "70-80", length: 75, chest: 54 },
  { label: "XL", height: "180-185", weight: "80-90", length: 78, chest: 56 },
  { label: "2XL", height: "185-190", weight: "90-100", length: 80, chest: 58 },
  { label: "3XL", height: "190-195", weight: "100-110", length: 82, chest: 60 },
  { label: "4XL", height: "195-200", weight: "110-120", length: 84, chest: 62 },
  { label: "5XL", height: "200-205", weight: "120-130", length: 86, chest: 64 },
];

export const shirtSizes: string[] = [...childSizes, ...adultSizes].map((s) => s.label);
