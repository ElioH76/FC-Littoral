/** Formatage et dates de la boutique (utilisable côté client et serveur). */
import type { StoreSettings } from "@/lib/store/types";

export const STORE_TZ = "Europe/Paris";

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const eurosRound = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

/** 3500 → « 35 € » ; 3550 → « 35,50 € ». */
export function formatCents(cents: number): string {
  return (cents % 100 === 0 ? eurosRound : euros).format(cents / 100);
}

/** Affichés tant que le retrait et le délai ne sont pas renseignés dans l'admin. */
export const PICKUP_LATER = "Le lieu et les horaires de retrait vous seront communiqués par e-mail.";
/** Condition de la précommande, rappelée avant le paiement tant qu'elle joue. */
export const minimumSentence = (minimum: number) =>
  `C'est une précommande : si les ventes de la boutique n'atteignent pas ${minimum} maillots au total, votre commande est annulée et vous êtes remboursé intégralement.`;

export const DELIVERY_LATER =
  "Vous recevrez un e-mail dès l'expédition de votre commande. Comptez ensuite environ 45 jours : c'est une estimation, qui peut varier.";

/** « DUPONT n° 10 », « DUPONT », « n° 10 » ou « » sans flocage. */
export function printLabel(i: { printName: string; printNumber: string }): string {
  return [i.printName, i.printNumber && `n° ${i.printNumber}`].filter(Boolean).join(" ");
}

/** Vrai s'il y a quelque chose à floquer : au moins une lettre, ou un numéro. */
export function hasPrint(i: { printName: string; printNumber: string }): boolean {
  return /\p{L}/u.test(i.printName) || i.printNumber !== "";
}

/** Nettoie la saisie du nom floqué : majuscules, lettres et séparateurs simples. */
export function cleanPrintName(input: string): string {
  return input.replace(/’/g, "'").toUpperCase().replace(/[^\p{L} '.\-]/gu, "").replace(/ {2,}/g, " ");
}

/** Saisie admin (« 12,50 ») → centimes. `null` si vide, NaN si invalide. */
export function parseEuros(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, "").replace(",", ".");
  if (s === "") return null;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
}

export function centsToInput(cents: number | null): string {
  if (cents == null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ",");
}

/** « 20 janvier 2027 à 23h59 » (heure de Paris, quel que soit l'appareil). */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", {
    timeZone: STORE_TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const time = d
    .toLocaleTimeString("fr-FR", { timeZone: STORE_TZ, hour: "2-digit", minute: "2-digit" })
    .replace(":", "h");
  return `${date.replace(/^1 /, "1er ")} à ${time}`;
}

/** Date courte pour les listes : « 23/12/2026 14:05 ». */
export function formatShort(iso: string): string {
  return new Date(iso)
    .toLocaleString("fr-FR", { timeZone: STORE_TZ, dateStyle: "short", timeStyle: "short" })
    .replace(",", "");
}

/** Décalage de Paris par rapport à UTC (ms) à un instant donné. */
function parisOffset(utcMs: number): number {
  const local = new Date(utcMs).toLocaleString("sv-SE", { timeZone: STORE_TZ });
  return Date.parse(`${local.replace(" ", "T")}Z`) - Math.floor(utcMs / 1000) * 1000;
}

/** « 2027-01-20T23:59 » (heure de Paris) → ISO UTC, heure d'été comprise. */
export function parisToIso(local: string): string {
  const wall = Date.parse(`${local.slice(0, 16)}:00Z`);
  if (Number.isNaN(wall)) throw new Error("Date invalide");
  let utc = wall - parisOffset(wall);
  utc = wall - parisOffset(utc);
  return new Date(utc).toISOString();
}

/** ISO UTC → valeur d'un <input type="datetime-local"> en heure de Paris. */
export function isoToParisInput(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("sv-SE", { timeZone: STORE_TZ }).slice(0, 16).replace(" ", "T");
}

export type SalePhase = "upcoming" | "open" | "closed";

/**
 * État de vente à un instant donné. Règle UNIQUE : le navigateur l'utilise pour
 * l'affichage, le serveur pour accepter ou refuser une commande.
 */
export function saleState(
  s: Pick<StoreSettings, "opensAt" | "closesAt" | "override">,
  now: number = Date.now(),
): { phase: SalePhase; countdownTo: string | null } {
  const opens = s.opensAt ? Date.parse(s.opensAt) : null;
  const closes = s.closesAt ? Date.parse(s.closesAt) : null;
  if (s.override === "closed") return { phase: "closed", countdownTo: null };
  if (s.override === "open") {
    return { phase: "open", countdownTo: closes && closes > now ? s.closesAt : null };
  }
  if (closes !== null && now >= closes) return { phase: "closed", countdownTo: null };
  if (opens !== null && now < opens) return { phase: "upcoming", countdownTo: s.opensAt };
  return { phase: "open", countdownTo: s.closesAt };
}

/** Avant la première ouverture, la collection reste cachée (même en fermeture forcée). */
export function notYetOpen(
  s: Pick<StoreSettings, "opensAt" | "override">,
  now: number = Date.now(),
): boolean {
  return s.override !== "open" && s.opensAt !== null && now < Date.parse(s.opensAt);
}
