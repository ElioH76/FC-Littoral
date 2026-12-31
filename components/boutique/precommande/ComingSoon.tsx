"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { countdownUnits, type SaleDates } from "@/components/boutique/precommande/sale";
import { formatDateTime, notYetOpen } from "@/lib/store/format";

const SHIRTS = "/boutique/attente-2026-2027.webp";

/**
 * Écran d'attente avant l'ouverture : les maillots, déjà présentés par le club, sans
 * fiches ni prix. À l'heure dite, la page est redemandée et la boutique prend la place.
 */
export function ComingSoon({ sale, renderedAt }: { sale: SaleDates; renderedAt: number }) {
  const router = useRouter();
  const [now, setNow] = useState(renderedAt);

  useEffect(() => {
    // Heure du serveur, et non celle du visiteur : son horloge peut être déréglée.
    const offset = renderedAt - Date.now();
    const id = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(id);
  }, [renderedAt]);

  const opening = !notYetOpen(sale, now);
  useEffect(() => {
    if (!opening) return;
    // Léger décalage au hasard : tous les visiteurs ne rechargent pas à la même seconde.
    const first = setTimeout(() => router.refresh(), Math.random() * 1500);
    const retry = setInterval(() => router.refresh(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(retry);
    };
  }, [opening, router]);

  // Fermeture forcée par l'admin : l'ouverture automatique n'aura pas lieu.
  const date = sale.override === "closed" ? null : sale.opensAt;
  const units = date ? countdownUnits(date, now) : [];

  return (
    <section className="relative isolate flex min-h-[calc(100svh-5rem)] flex-col overflow-hidden border-b border-white/10">
      <div aria-hidden className="absolute inset-0 -z-10">
        <div className="soon-halo absolute inset-x-0 bottom-0 h-3/4" />
      </div>
      <div className="container relative z-10 flex flex-col items-center pt-14 text-center md:pt-20">
        <h1 className="display text-[clamp(2.9rem,8.5vw,6.5rem)] leading-[1.2] sm:leading-[1.08] text-bone">
          {opening ? "C'est parti" : "La boutique ouvre bientôt"}
        </h1>
        <p className="mt-4 max-w-xl text-lg text-bone-dim md:text-xl">
          {opening ? (
            "La boutique s'ouvre, un instant…"
          ) : date ? (
            <>
              Rendez-vous le <strong className="text-bone">{formatDateTime(date)}</strong> pour
              commander votre maillot.
            </>
          ) : (
            "La date d'ouverture sera annoncée prochainement."
          )}
        </p>
        {!opening && units.length > 0 && (
          <div
            role="timer"
            aria-label="Temps restant avant l'ouverture"
            className="mt-8 grid w-full max-w-2xl grid-cols-4 divide-x divide-white/15 md:mt-10"
          >
            {units.map((u) => (
              <div key={u.label} className="px-1">
                <span className="block font-display text-[clamp(3rem,11vw,6.5rem)] leading-none tabular-nums text-gold-bright">
                  {String(u.value).padStart(2, "0")}
                </span>
                <span className="mt-2 block text-sm text-bone-dim md:text-base">{u.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div aria-hidden className="relative left-1/2 mt-10 w-[185%] max-w-[1500px] flex-1 -translate-x-1/2 sm:w-[120%] lg:w-full">
        <div className="soon-shirts relative mx-auto aspect-[2000/860] w-full">
          <Image src={SHIRTS} alt="" fill priority sizes="(max-width: 640px) 185vw, 1500px" className="object-contain brightness-[0.45]" />
          <Image src={SHIRTS} alt="" fill sizes="(max-width: 640px) 185vw, 1500px" className="soon-beam object-contain" />
        </div>
      </div>
    </section>
  );
}
