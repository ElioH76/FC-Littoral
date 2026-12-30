import { adultSizes, childSizes, shirtSizes, type SizeRow } from "@/data/tailles";
import { cn } from "@/lib/utils";

function SizeTable({ title, rows, selected }: { title: string; rows: SizeRow[]; selected: string }) {
  const weight = rows.some((r) => r.weight);
  const cell = "px-1.5 py-2 text-right tabular-nums sm:px-3";
  return (
    <table className="w-full border-collapse text-[13px] text-bone-dim sm:text-sm">
      <caption className="pb-1.5 text-left font-heading text-sm font-extrabold text-bone">{title}</caption>
      <thead>
        <tr className="border-b border-white/20 align-bottom text-xs text-bone">
          <th scope="col" className="py-2 pr-1.5 text-left font-semibold">Taille</th>
          <th scope="col" className={cn(cell, "font-semibold")}>Stature (cm)</th>
          {weight && <th scope="col" className={cn(cell, "font-semibold")}>Poids (kg)</th>}
          <th scope="col" className={cn(cell, "font-semibold")}>Longueur (cm)</th>
          <th scope="col" className={cn(cell, "font-semibold")}>Poitrine (cm)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr
            key={r.label}
            className={cn("border-b border-white/10", r.label === selected && "bg-gold/15 text-bone")}
          >
            <th scope="row" className="whitespace-nowrap py-2 pl-1.5 pr-1.5 text-left font-bold text-bone">
              {r.label}
            </th>
            <td className={cn(cell, "whitespace-nowrap")}>{r.height}</td>
            {weight && <td className={cn(cell, "whitespace-nowrap")}>{r.weight}</td>}
            <td className={cell}>{String(r.length).replace(".", ",")}</td>
            <td className={cell}>{r.chest}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Conseil de coupe toujours visible, tableau du fournisseur à déplier. */
export function SizeGuide({ available, selected }: { available: string[]; selected: string }) {
  // Une taille en vente absente du tableau : tout montrer plutôt que masquer des lignes.
  const matched = available.every((label) => shirtSizes.includes(label));
  const only = (rows: SizeRow[]) => rows.filter((r) => !matched || available.includes(r.label));
  const children = only(childSizes);
  const adults = only(adultSizes);
  return (
    <div className="mt-4 max-w-lg text-sm leading-relaxed text-bone-dim">
      <p>
        <strong className="text-bone">Guide des tailles.</strong> Vous aimez le maillot près du corps ?
        Prenez votre taille habituelle. Vous le préférez plus ample ? Prenez une taille au-dessus.
      </p>
      {children.length + adults.length > 0 && (
        <details className="mt-3 border-y border-white/10">
          <summary className="cursor-pointer py-3 font-semibold text-bone hover:text-gold-bright">
            Voir le tableau des tailles
          </summary>
          <div className="space-y-6 pb-4 pt-1">
            {children.length > 0 && <SizeTable title="Enfant" rows={children} selected={selected} />}
            {adults.length > 0 && <SizeTable title="Adulte" rows={adults} selected={selected} />}
            <p>
              {children.length > 0 &&
                "Pour un enfant, fiez-vous à sa stature plutôt qu'à son âge. Le numéro entre parenthèses est la taille du fabricant. "}
              Longueur et poitrine sont mesurées sur le maillot posé à plat, avec un écart possible de 1 à
              3 cm.
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
