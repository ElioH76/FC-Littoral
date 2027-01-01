"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { cleanPrintName, printLabel } from "@/lib/store/format";
import { MAX_LINE_QTY, PRINT_NAME_MAX, type ExtraShirt } from "@/lib/store/types";

export interface ExtraOption {
  id: string;
  name: string;
  sizes: string[];
  personalization: boolean;
}

/** Maillots ajoutés à la main à la commande fournisseur, sans passer par une vente. */
export function ExtraShirts({ shirts, options }: { shirts: ExtraShirt[]; options: ExtraOption[] }) {
  const { run, busy, error } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState(options[0]?.id ?? "");
  const [size, setSize] = useState("");
  const [printName, setPrintName] = useState("");
  const [printNumber, setPrintNumber] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");

  const chosen = options.find((o) => o.id === product);

  return (
    <section aria-labelledby="hors-boutique" className="border border-white/10 bg-ink-800 p-5">
      <h2 id="hors-boutique" className="text-base font-extrabold text-bone">Maillots hors boutique</h2>
      <p className="mb-4 mt-1 max-w-3xl text-sm text-bone-dim">
        Ajoutés à la main, ils partent dans l&apos;export fournisseur avec les autres. Ce ne sont pas
        des ventes : rien dans le chiffre d&apos;affaires, les commissions du club ou le minimum.
      </p>
      {shirts.length > 0 && (
        <ul className="mb-4 divide-y divide-white/10 border-y border-white/10 text-sm">
          {shirts.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <span className="text-bone">
                {s.quantity} × {s.name}{" "}
                <span className="text-bone-dim">
                  {s.size}
                  {printLabel(s) && ` (${printLabel(s)})`}
                </span>
              </span>
              {s.note && <span className="text-bone-dim">{s.note}</span>}
              <button
                type="button"
                disabled={busy}
                className="ml-auto text-sm font-bold text-gold-bright underline underline-offset-4 disabled:opacity-50"
                onClick={() => {
                  if (confirm(`Retirer « ${s.quantity} × ${s.name}, ${s.size} » de la commande fournisseur ?`)) {
                    run("remove-extra", { id: s.id });
                  }
                }}
              >
                Retirer<span className="sr-only"> {s.name}, {s.size}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!open ? (
        <div className="space-y-3">
          <ErrorText>{error}</ErrorText>
          <Button variant="outline" size="sm" className="rounded-md" disabled={!options.length} onClick={() => setOpen(true)}>
            Ajouter un maillot
          </Button>
        </div>
      ) : (
        <form
          className="max-w-3xl space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run("add-extra", { productId: product, size, printName, printNumber, quantity, note });
            if (!ok) return;
            setOpen(false);
            setSize("");
            setPrintName("");
            setPrintNumber("");
            setQuantity(1);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Labeled label="Modèle">
              <select
                className={field}
                value={product}
                onChange={(e) => {
                  const next = options.find((o) => o.id === e.target.value);
                  setProduct(e.target.value);
                  if (next && !next.sizes.includes(size)) setSize("");
                  if (next && !next.personalization) {
                    setPrintName("");
                    setPrintNumber("");
                  }
                }}
              >
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </Labeled>
            <Labeled label="Taille">
              <select className={field} required value={size} onChange={(e) => setSize(e.target.value)}>
                <option value="" disabled>Choisir</option>
                {chosen?.sizes.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Labeled>
            {chosen?.personalization && (
              <>
                <Labeled label="Nom floqué">
                  <input
                    className={field}
                    value={printName}
                    onChange={(e) => setPrintName(cleanPrintName(e.target.value).slice(0, PRINT_NAME_MAX))}
                  />
                </Labeled>
                <Labeled label="Numéro">
                  <input
                    className={field}
                    inputMode="numeric"
                    value={printNumber}
                    onChange={(e) => setPrintNumber(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  />
                </Labeled>
              </>
            )}
            <Labeled label="Quantité">
              <select className={field} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
                {Array.from({ length: MAX_LINE_QTY }, (_, n) => <option key={n + 1} value={n + 1}>{n + 1}</option>)}
              </select>
            </Labeled>
            <Labeled label="Pour qui (interne)" hint="Visible ici seulement, pas par le fournisseur.">
              <input className={field} maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} />
            </Labeled>
          </div>
          <ErrorText>{error}</ErrorText>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="sm" className="rounded-md" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              Ajouter à la commande
            </Button>
            <Button type="button" size="sm" variant="outline" className="rounded-md" disabled={busy} onClick={() => setOpen(false)}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
