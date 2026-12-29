"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { centsToInput, formatCents, parseEuros } from "@/lib/store/format";

/** Enregistre un virement DÉJÀ effectué. Ne déclenche aucun virement. */
export function TransferForm({ dueCents, today }: { dueCents: number; today: string }) {
  const { run, busy, error, setError } = useAdminAction();
  const blank = {
    date: today,
    amount: dueCents > 0 ? centsToInput(dueCents) : "",
    reference: "",
    periodFrom: "",
    periodTo: today,
  };
  const [f, setF] = useState(blank);
  const bind = (key: keyof typeof f) => ({
    className: field,
    value: f[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF((p) => ({ ...p, [key]: e.target.value })),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseEuros(f.amount);
    if (!amountCents) return setError("Indique un montant valide.");
    if (!f.date || !f.periodFrom || !f.periodTo) return setError("Indique la date et la période concernée.");
    if (
      amountCents > dueCents &&
      !confirm(`Ce montant dépasse la commission due (${formatCents(Math.max(0, dueCents))}). L'enregistrer quand même ?`)
    ) return;
    const ok = await run("add-transfer", {
      date: f.date,
      amountCents,
      reference: f.reference,
      periodFrom: f.periodFrom,
      periodTo: f.periodTo,
    });
    if (ok) setF({ ...blank, amount: "", reference: "" });
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-5">
      <div className="grid gap-5 sm:grid-cols-3">
        <Labeled label="Date du virement"><input type="date" {...bind("date")} /></Labeled>
        <Labeled label="Montant reversé (€)"><input inputMode="decimal" {...bind("amount")} /></Labeled>
        <Labeled label="Référence du virement"><input maxLength={120} {...bind("reference")} /></Labeled>
        <Labeled label="Période : du"><input type="date" {...bind("periodFrom")} /></Labeled>
        <Labeled label="Période : au"><input type="date" {...bind("periodTo")} /></Labeled>
      </div>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" className="rounded-md" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Enregistrer le reversement
      </Button>
    </form>
  );
}
