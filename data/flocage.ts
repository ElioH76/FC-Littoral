/**
 * Aperçu du flocage : pour chaque photo de dos, la même photo sans nom ni numéro
 * et l'emplacement du texte (repère de 1000 × 1250, la taille des images).
 * Une photo absente de cette liste n'a simplement pas d'aperçu en direct.
 */
export interface PrintPreview {
  /** Photo de dos sans nom ni numéro. */
  blank: string;
  color: string;
  /** Filet clair au centre des chiffres. */
  inline?: string;
  /** Milieu du texte. */
  centerX: number;
  number: { top: number; height: number };
  name: { baseline: number; maxWidth: number };
}

export const printPreviews: Record<string, PrintPreview> = {
  "/boutique/maillot-domicile-2026-2027-dos.webp": {
    blank: "/boutique/maillot-domicile-2026-2027-dos-vierge.webp",
    color: "#153C27",
    inline: "#F7C81C",
    centerX: 501,
    number: { top: 404, height: 328 },
    name: { baseline: 880, maxWidth: 380 },
  },
  "/boutique/maillot-exterieur-2026-2027-dos.webp": {
    blank: "/boutique/maillot-exterieur-2026-2027-dos-vierge.webp",
    color: "#F8F8F8",
    centerX: 502,
    number: { top: 358, height: 316 },
    name: { baseline: 831, maxWidth: 400 },
  },
};
