import { cn } from "@/lib/utils";

/** Avancement vers le minimum de maillots qui déclenche la fabrication. */
export function MinimumBar({ sold, minimum }: { sold: number; minimum: number }) {
  const reached = sold >= minimum;
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4 text-sm text-bone-dim">
        <span>
          <strong className="mr-1 font-display text-2xl font-normal tabular-nums text-bone">{sold}</strong>{" "}
          maillot{sold > 1 ? "s" : ""} commandé{sold > 1 ? "s" : ""}
        </span>
        <span className={reached ? "font-semibold text-forest-bright" : undefined}>
          {reached ? `Minimum de ${minimum} atteint` : `minimum ${minimum}`}
        </span>
      </p>
      <div
        role="progressbar"
        aria-label="Maillots commandés"
        aria-valuemin={0}
        aria-valuemax={minimum}
        aria-valuenow={Math.min(sold, minimum)}
        className="mt-2 h-2 bg-white/10"
      >
        <div
          className={`h-full ${reached ? "bg-forest" : "bg-gold"}`}
          style={{ width: `${Math.min(100, (sold / minimum) * 100)}%` }}
        />
      </div>
    </div>
  );
}

/** Renvoi de l'astérisque placé à côté du prix des maillots. */
export function MinimumNote({ minimum, className }: { minimum: number; className?: string }) {
  return (
    <p className={cn("text-sm text-bone-dim", className)}>
      * Les maillots seront validés à partir de {minimum} vente{minimum > 1 ? "s" : ""}.
    </p>
  );
}
