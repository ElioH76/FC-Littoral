"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { FormField, inputClass, squared } from "@/components/boutique/precommande/ui";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/store/format";
import { cn } from "@/lib/utils";

const EMPTY = { name: "", number: "", email: "", items: "" };
type Fields = typeof EMPTY;
type Errors = Partial<Record<keyof Fields, string>>;

function validate(f: Fields): Errors {
  const errors: Errors = {};
  if (!f.name.trim()) errors.name = "Indiquez votre nom et votre prénom.";
  if (!/^FCL-\d+$/i.test(f.number.trim())) {
    errors.number = "Il figure dans votre e-mail de confirmation, par exemple FCL-1001.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) {
    errors.email = "Indiquez l'adresse e-mail utilisée pour commander.";
  }
  return errors;
}

/** Nouvelle étape : amène la page et le lecteur d'écran au début du contenu. */
const focusStep = (el: HTMLElement | null) => {
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: "start" });
};

/** Deux étapes imposées : la déclaration, puis sa confirmation. */
export function WithdrawalForm() {
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<{ declaredAt: string; already: boolean } | null>(null);

  const bind = (name: keyof Fields) => ({
    id: name,
    name,
    value: fields[name],
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFields((f) => ({ ...f, [name]: e.target.value }));
      setErrors((x) => ({ ...x, [name]: undefined }));
    },
  });

  function check(e: React.FormEvent) {
    e.preventDefault();
    const found = validate(fields);
    setErrors(found);
    setFailure(null);
    const first = Object.keys(found)[0];
    if (first) document.getElementById(first)?.focus();
    else setReview(true);
  }

  async function confirm() {
    setBusy(true);
    setFailure(null);
    try {
      const res = await fetch("/api/boutique/retractation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...fields, confirm: true }),
      });
      const data = await res.json();
      if (data.ok) setDone(data);
      else setFailure(data.error);
    } catch {
      setFailure("Connexion impossible. Votre demande n'est pas partie : réessayez.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div ref={focusStep} tabIndex={-1} role="status" className="max-w-2xl scroll-mt-44 outline-none border-l-4 border-forest-bright bg-ink-600 px-5 py-4 text-bone">
        <p className="font-bold">
          {done.already ? "Votre rétractation était déjà enregistrée." : "Votre rétractation est enregistrée."}
        </p>
        <p className="mt-2 text-bone-dim">
          Commande {fields.number.trim().toUpperCase()}, déclaration du {formatDateTime(done.declaredAt)} (heure
          de Paris). Un accusé de réception est envoyé à {fields.email.trim()}. Le vendeur vous
          écrira pour le retour et le remboursement.
        </p>
      </div>
    );
  }

  const alert = failure && (
    <p role="alert" className="border-l-4 border-red-400 bg-ink px-4 py-3 text-sm text-red-200">
      {failure}
    </p>
  );

  if (review) {
    const rows = [
      ["Nom", fields.name],
      ["Commande", fields.number.toUpperCase()],
      ["E-mail", fields.email],
      ["Articles concernés", fields.items.trim() || "Tous les articles sans flocage"],
    ];
    return (
      <div className="max-w-2xl space-y-6">
        <h2 ref={focusStep} tabIndex={-1} className="scroll-mt-44 text-xl font-extrabold text-bone outline-none">Vérifiez avant de confirmer</h2>
        <dl className="divide-y divide-white/10 border-y border-white/10">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
              <dt className="text-bone-dim">{label}</dt>
              <dd className="min-w-0 break-words font-semibold text-bone">{value}</dd>
            </div>
          ))}
        </dl>
        {alert}
        <div className="flex flex-wrap gap-3">
          <Button type="button" size="lg" className={squared} disabled={busy} onClick={confirm}>
            {busy && <Loader2 className="animate-spin" aria-hidden />} Confirmer la rétractation
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className={squared}
            disabled={busy}
            onClick={() => setReview(false)}
          >
            Modifier
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={check} noValidate className="max-w-2xl space-y-5">
      <FormField id="name" label="Nom et prénom" error={errors.name}>
        <input {...bind("name")} className={inputClass} autoComplete="name" />
      </FormField>
      <FormField id="number" label="Numéro de commande" error={errors.number}>
        <input {...bind("number")} className={inputClass} placeholder="FCL-1001" autoComplete="off" />
      </FormField>
      <FormField id="email" label="E-mail de la commande" error={errors.email}>
        <input {...bind("email")} className={inputClass} type="email" autoComplete="email" />
      </FormField>
      <FormField
        id="items"
        label="Articles concernés (facultatif)"
        hint="Laissez vide pour tous les articles sans flocage."
      >
        <textarea {...bind("items")} className={cn(inputClass, "h-auto py-3")} rows={2} maxLength={300} />
      </FormField>
      <Button type="submit" size="lg" className={squared}>
        Continuer
      </Button>
    </form>
  );
}
