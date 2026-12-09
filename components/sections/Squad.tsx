"use client";

import { useState } from "react";

import type { Player, StaffMember } from "@/types";
import { cn } from "@/lib/utils";
import { PlayerCard } from "@/components/cards/PlayerCard";
import { Reveal } from "@/components/ui/reveal";

/** Catégories de postes, dans l'ordre d'affichage. */
const GROUPS: { label: string; match: (pos: string) => boolean }[] = [
  { label: "Gardiens", match: (p) => /gardien/i.test(p) },
  {
    label: "Défenseurs",
    match: (p) =>
      /(défenseur|defenseur|latéral|lateral|piston|arrière|arriere)/i.test(p),
  },
  { label: "Milieux", match: (p) => /milieu/i.test(p) },
  {
    label: "Attaquants",
    match: (p) => /(ailier|attaquant|buteur|avant)/i.test(p),
  },
];

const byNumber = (a: Player, b: Player) => (a.number ?? 99) - (b.number ?? 99);

export function Squad({
  players,
  staff = [],
  topScorerName,
}: {
  players: Player[];
  /** Encadrement : bloc fixe, visible quel que soit le poste sélectionné. */
  staff?: StaffMember[];
  topScorerName?: string;
}) {
  // Répartition par poste (sans doublon), groupes non vides uniquement.
  const used = new Set<string>();
  const groups = GROUPS.map((g) => {
    const list = players
      .filter((p) => !used.has(p.name) && g.match(p.position))
      .sort(byNumber);
    list.forEach((p) => used.add(p.name));
    return { label: g.label, list };
  }).filter((g) => g.list.length > 0);

  const rest = players.filter((p) => !used.has(p.name)).sort(byNumber);
  // Sans poste renseigné (ex. U13) : un seul groupe « Joueurs ».
  if (rest.length) groups.push({ label: groups.length ? "Autres" : "Joueurs", list: rest });

  const [active, setActive] = useState(0);
  if (groups.length === 0) return null;
  const current = groups[Math.min(active, groups.length - 1)];

  return (
    <div>
      {/* Sous-onglets par poste */}
      <div
        role="tablist"
        aria-label="Filtrer par poste"
        className="flex flex-wrap gap-x-5 gap-y-1"
      >
        {groups.map((g, i) => (
          <button
            key={g.label}
            role="tab"
            aria-selected={i === active}
            onClick={() => setActive(i)}
            className={cn(
              "inline-flex items-center gap-2 border-b-2 py-2 font-display text-sm uppercase tracking-wide transition-colors",
              i === active
                ? "border-gold text-forest"
                : "border-transparent text-ink/50 hover:text-ink",
            )}
          >
            {g.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs",
                i === active
                  ? "bg-forest text-white"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {g.list.length}
            </span>
          </button>
        ))}
      </div>

      {/* Cartes du poste sélectionné */}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {current.list.map((p, i) => (
          <Reveal key={`${current.label}-${p.name}`} delay={(i % 5) * 60}>
            <PlayerCard player={p} topScorer={p.name === topScorerName} />
          </Reveal>
        ))}
      </div>

      {/* Staff (fixe, hors sous-onglets) */}
      {staff.length > 0 && (
        <div className="mt-12 border-t pt-8">
          <h3 className="inline-flex items-center gap-2 border-b-2 border-gold py-2 font-display text-sm uppercase tracking-wide text-forest">
            Staff
            <span className="rounded-full bg-forest px-1.5 text-xs text-white">
              {staff.length}
            </span>
          </h3>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {staff.map((s, i) => (
              <Reveal key={`staff-${s.name}`} delay={(i % 5) * 60}>
                <PlayerCard player={{ name: s.name, position: s.role, photo: s.photo }} />
              </Reveal>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
