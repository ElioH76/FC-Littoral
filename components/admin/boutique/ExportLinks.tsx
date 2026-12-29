import { Download } from "lucide-react";

const link =
  "inline-flex h-10 items-center gap-2 rounded-md border border-white/20 px-3.5 text-sm font-bold text-bone transition-colors hover:border-gold hover:text-gold-bright";

/** Téléchargements : récapitulatif fournisseur et détail des commandes. */
export function ExportLinks() {
  const url = (type: string, format: string) => `/api/admin/boutique/export?type=${type}&format=${format}`;
  return (
    <div className="grid gap-6 border border-white/10 bg-ink-800 p-5 sm:grid-cols-2">
      {[
        {
          type: "fournisseur",
          title: "Export fournisseur",
          text: "Quantités par produit et par taille. L'Excel ajoute la liste des flocages. Sans coordonnées clients.",
        },
        {
          type: "detail",
          title: "Export détaillé",
          text: "Chaque commande payée, article par article, avec les coordonnées.",
        },
      ].map((e) => (
        <div key={e.type}>
          <h2 className="text-base font-extrabold text-bone">{e.title}</h2>
          <p className="mb-3 mt-1 text-sm text-bone-dim">{e.text}</p>
          <div className="flex gap-2.5">
            <a href={url(e.type, "xlsx")} className={link}>
              <Download className="h-4 w-4" aria-hidden /> Excel
            </a>
            <a href={url(e.type, "csv")} className={link}>
              <Download className="h-4 w-4" aria-hidden /> CSV
            </a>
          </div>
        </div>
      ))}
    </div>
  );
}
