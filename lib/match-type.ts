import type { Fixture, MatchType } from "@/types";

/**
 * Déduit le type d'un match à partir de son libellé de compétition FFF.
 * La FFF ne renvoie pas de code fiable côté match : on s'appuie sur le nom
 * ("Coupe de …", "Match de préparation", "Championnat …").
 */
export function matchTypeFromCompetition(competition: string): MatchType {
  const c = competition.toLowerCase();
  if (/coupe|challenge|troph[ée]e/.test(c)) return "coupe";
  if (/pr[ée]paration|amic|tournoi|gala/.test(c)) return "amical";
  return "championnat";
}

/**
 * Type effectif d'un match : le type explicite s'il détecte autre chose que
 * du championnat, sinon on privilégie la déduction du libellé (le `type`
 * stocké côté FFF est figé à "championnat").
 */
export function resolveMatchType(
  fixture: Pick<Fixture, "competition" | "type">,
): MatchType {
  if (fixture.type && fixture.type !== "championnat") return fixture.type;
  return matchTypeFromCompetition(fixture.competition);
}

const SMALL_WORDS = new Set(["de", "du", "des", "la", "le", "les", "et", "d'", "l'"]);
const ACCENTS: Record<string, string> = { andre: "André", rene: "René", federation: "Fédération" };

/**
 * Nom lisible d'une coupe, depuis le libellé FFF du match :
 * "COUPE DE NORMANDIE SEN - 11teamsports • J3" → "Coupe de Normandie",
 * "COUPE ANDRE CAILLOT • J1" → "Coupe André Caillot".
 * Sert de clé pour séparer les coupes dans l'onglet Stats.
 */
export function cupName(competition: string): string {
  const base = competition
    .split("•")[0]
    .split(" - ")[0] // sponsor ("- 11teamsports")
    .replace(/\b(SENIORS?|SEN|SEM|U\d{1,2})\b/gi, "") // catégorie
    .replace(/\s+/g, " ")
    .trim();
  if (!base) return "Coupe";
  return base
    .toLowerCase()
    .split(" ")
    .map((w, i) => {
      if (i > 0 && SMALL_WORDS.has(w)) return w;
      if (!/[aeiouyéè]/.test(w)) return w.toUpperCase(); // sigle (DFSM…)
      return ACCENTS[w] ?? w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}

/**
 * Libellé court + habillage couleur (DA or / vert / neutre) par type.
 * - `badge` : la pastille (point + libellé).
 * - `row`   : fond léger de la ligne de match + accent au survol.
 */
export const MATCH_TYPE_META: Record<
  MatchType,
  { label: string; badge: string; dot: string; row: string }
> = {
  championnat: {
    label: "Championnat",
    badge: "border-forest/30 bg-forest/10 text-forest-600",
    dot: "bg-forest",
    row: "bg-forest/10 hover:bg-forest/20",
  },
  coupe: {
    label: "Coupe",
    badge: "border-gold/40 bg-gold-50 text-gold-700",
    dot: "bg-gold",
    row: "bg-gold/10 hover:bg-gold/20",
  },
  amical: {
    label: "Amical",
    badge: "border-sky-300 bg-sky-100 text-sky-700",
    dot: "bg-sky-500",
    row: "bg-sky-500/10 hover:bg-sky-500/20",
  },
};
