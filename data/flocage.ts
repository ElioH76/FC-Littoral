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
  /** Numéro d'exemple de la photo, 10 par défaut. */
  sampleNumber?: string;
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
  "/boutique/maillot-gardien-violet-2026-2027-dos.webp": {
    blank: "/boutique/maillot-gardien-violet-2026-2027-dos-vierge.webp",
    color: "#F6F6F6",
    inline: "#2E0F6E",
    centerX: 506,
    number: { top: 378, height: 290 },
    name: { baseline: 815, maxWidth: 400 },
    sampleNumber: "1",
  },
  "/boutique/maillot-gardien-vert-2026-2027-dos.webp": {
    blank: "/boutique/maillot-gardien-vert-2026-2027-dos-vierge.webp",
    color: "#F6F6F6",
    centerX: 506,
    number: { top: 378, height: 290 },
    name: { baseline: 815, maxWidth: 400 },
    sampleNumber: "1",
  },
};
