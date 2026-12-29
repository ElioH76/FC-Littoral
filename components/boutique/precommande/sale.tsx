"use client";

import { useEffect, useState } from "react";

import { MinimumBar } from "@/components/boutique/precommande/MinimumBar";
import { formatDateTime, saleState, type SalePhase } from "@/lib/store/format";
import type { PublicSettings } from "@/lib/store/types";
import { cn } from "@/lib/utils";

export type SaleDates = Pick<PublicSettings, "opensAt" | "closesAt" | "override">;

/**
 * État de vente mis à jour en direct. Le premier rendu reprend l'heure du
 * serveur (`renderedAt`) pour que le HTML et le navigateur soient d'accord.
 * Affichage uniquement : le serveur revérifie la période à chaque commande.
 */
export function useSale(sale: SaleDates, renderedAt: number) {
  const [now, setNow] = useState(renderedAt);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return { now, ...saleState(sale, now) };
}

const CLOSED_LABEL = "Les précommandes sont terminées";

export function phaseMessage(phase: SalePhase, sale: SaleDates): string | null {
  if (phase === "closed") return CLOSED_LABEL;
  if (phase === "upcoming" && sale.opensAt) return `Ouverture le ${formatDateTime(sale.opensAt)}`;
  return null;
}

/** Date limite + compte à rebours. */
export function Countdown({ sale, renderedAt }: { sale: SaleDates; renderedAt: number }) {
  const { now, phase, countdownTo } = useSale(sale, renderedAt);

  if (phase === "closed") {
    return (
      <p className="border-l-4 border-gold bg-ink-800 px-5 py-4 font-heading text-lg font-extrabold uppercase text-bone">
        {CLOSED_LABEL}
      </p>
    );
  }
  if (!countdownTo) {
    return (
      <p className="border-l-4 border-forest bg-ink-800 px-5 py-4 font-heading text-lg font-extrabold uppercase text-bone">
        Précommandes ouvertes
      </p>
    );
  }

  const left = Math.max(0, Math.floor((Date.parse(countdownTo) - now) / 1000));
  const units = [
    { value: Math.floor(left / 86_400), label: "jours" },
    { value: Math.floor(left / 3600) % 24, label: "heures" },
    { value: Math.floor(left / 60) % 60, label: "min" },
    { value: left % 60, label: "sec" },
  ];
  return (
    <div>
      <p className="text-sm text-bone-dim">
        {phase === "upcoming" ? "Ouverture des commandes le" : "Commandes ouvertes jusqu'au"}{" "}
        <strong className="whitespace-nowrap text-bone">{formatDateTime(countdownTo)}</strong>
      </p>
      <div className="mt-3 flex max-w-sm divide-x divide-white/10 border-y border-white/10" role="timer">
        {units.map((u) => (
          <div key={u.label} className="flex-1 py-3 text-center">
            <span className="block font-display text-3xl tabular-nums text-gold-bright sm:text-4xl">
              {String(u.value).padStart(2, "0")}
            </span>
            <span className="text-xs text-bone-dim">{u.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Accueil : où en est-on du minimum de maillots ? Masqué une fois la vente fermée. */
export function MinimumProgress({
  sale,
  renderedAt,
  sold,
  minimum,
}: {
  sale: SaleDates;
  renderedAt: number;
  sold: number;
  minimum: number;
}) {
  const { phase } = useSale(sale, renderedAt);
  if (minimum === 0 || phase === "closed") return null;
  return (
    <div className="mt-6 max-w-sm">
      <MinimumBar sold={sold} minimum={minimum} />
      {sold < minimum && (
        <p className="mt-2 text-sm text-bone-dim">
          Si le minimum n&apos;est pas atteint à la clôture, vous êtes remboursé intégralement.
        </p>
      )}
    </div>
  );
}

/** Rappel d'état (fermée / pas encore ouverte) ; rien si les ventes sont ouvertes. */
export function SaleNotice({
  sale,
  renderedAt,
  className,
}: {
  sale: SaleDates;
  renderedAt: number;
  className?: string;
}) {
  const { phase } = useSale(sale, renderedAt);
  const message = phaseMessage(phase, sale);
  if (!message) return null;
  return (
    <p
      role="status"
      className={cn(
        "border-l-4 border-gold bg-ink-800 px-4 py-3 font-heading text-sm font-bold uppercase text-bone",
        className,
      )}
    >
      {message}
    </p>
  );
}
