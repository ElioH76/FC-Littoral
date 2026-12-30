/**
 * Commande fournisseur, rédigée en anglais : nom et couleur de chaque modèle, d'après
 * sa référence interne. Ses photos sont à côté (`<référence>-front.jpg` et `-back.jpg`) :
 * Excel n'affiche pas le format webp de la boutique. Un produit absent d'ici garde son
 * nom français et n'a pas de photo dans l'export.
 */
export const supplierModels: Record<string, { name: string; color: string }> = {
  "FCL-DOM-2627": { name: "Home shirt", color: "Yellow" },
  "FCL-EXT-2627": { name: "Away shirt", color: "Black" },
  "FCL-GKD-2627": { name: "Goalkeeper home shirt", color: "Purple" },
  "FCL-GKE-2627": { name: "Goalkeeper away shirt", color: "Green" },
};

/** « 2-3 ans (16) » devient « 16 (kids 2-3 yrs) » : le numéro est celui du fournisseur. */
export function supplierSize(label: string): string {
  return label.replace(/^(.+) ans \((\d+)\)$/, "$2 (kids $1 yrs)");
}
