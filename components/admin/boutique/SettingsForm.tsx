"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, area, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { centsToInput, isoToParisInput, parisToIso, parseEuros } from "@/lib/store/format";
import type { StoreOverride, StoreSettings } from "@/lib/store/types";

export function SettingsForm({ settings }: { settings: StoreSettings }) {
  const { run, busy, error, setError } = useAdminAction();
  const [s, setS] = useState(settings);
  const [opens, setOpens] = useState(isoToParisInput(settings.opensAt));
  const [closes, setCloses] = useState(isoToParisInput(settings.closesAt));
  const [fee, setFee] = useState(centsToInput(settings.shippingFeeCents));
  const [minimum, setMinimum] = useState(String(settings.minimumQuantity));
  const [saved, setSaved] = useState(false);

  const set = <K extends keyof StoreSettings>(key: K, value: StoreSettings[K]) => {
    setS((p) => ({ ...p, [key]: value }));
    setSaved(false);
  };
  const legal = (key: keyof StoreSettings["legal"], value: string) => {
    setS((p) => ({ ...p, legal: { ...p.legal, [key]: value } }));
    setSaved(false);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const shippingFeeCents = parseEuros(fee);
    if (Number.isNaN(shippingFeeCents)) return setError("Frais de livraison invalides.");
    if (!/^\d+$/.test(minimum.trim())) return setError("Minimum de maillots : nombre entier attendu (0 = aucun).");
    let dates: Pick<StoreSettings, "opensAt" | "closesAt">;
    try {
      dates = {
        opensAt: opens ? parisToIso(opens) : null,
        closesAt: closes ? parisToIso(closes) : null,
      };
    } catch {
      return setError("Date invalide.");
    }
    if (await run("save-settings", { ...s, ...dates, shippingFeeCents, minimumQuantity: Number(minimum) })) setSaved(true);
  }

  const input = (value: string, onChange: (v: string) => void, props = {}) => (
    <input className={field} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
  );

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-12">
      <Group title="Présentation">
        <Labeled label="Nom de la boutique">{input(s.name, (v) => set("name", v))}</Labeled>
        <Labeled label="Devise">
          <input className={field} value="Euro (EUR)" disabled />
        </Labeled>
        <Labeled label="Titre de la bannière">{input(s.heroTitle, (v) => set("heroTitle", v))}</Labeled>
        <Labeled label="Sous-titre">{input(s.heroSubtitle, (v) => set("heroSubtitle", v))}</Labeled>
        <ImageField label="Logo" value={s.logoUrl} onChange={(v) => set("logoUrl", v)} onError={setError} />
        <ImageField
          label="Bannière"
          hint="Image à fond transparent de préférence (PNG ou WebP)."
          value={s.bannerUrl}
          onChange={(v) => set("bannerUrl", v)}
          onError={setError}
        />
      </Group>

      <Group title="Période de vente" note="Heures de Paris. À la fermeture, le serveur refuse toute nouvelle commande.">
        <Labeled label="Ouverture" hint="Vide = ouverte immédiatement.">
          {input(opens, (v) => { setOpens(v); setSaved(false); }, { type: "datetime-local" })}
        </Labeled>
        <Labeled label="Fermeture">
          {input(closes, (v) => { setCloses(v); setSaved(false); }, { type: "datetime-local" })}
        </Labeled>
        <Labeled
          label="Minimum de maillots à vendre"
          hint="Tous modèles confondus, affiché aux clients. 0 = pas de minimum."
          className="sm:col-span-2"
        >
          {input(minimum, (v) => { setMinimum(v); setSaved(false); }, { inputMode: "numeric" })}
        </Labeled>
        <Labeled label="État de la boutique" className="sm:col-span-2">
          <select className={field} value={s.override} onChange={(e) => set("override", e.target.value as StoreOverride)}>
            <option value="auto">Suivre les dates ci-dessus</option>
            <option value="open">Ouverte, même après la date limite</option>
            <option value="closed">Fermée</option>
          </select>
        </Labeled>
      </Group>

      <Group title="Remise des commandes">
        <Check label="Proposer le retrait au club" checked={s.pickupEnabled} onChange={(v) => set("pickupEnabled", v)} />
        <Labeled label="Lieu et modalités du retrait" className="sm:col-span-2">
          <textarea className={area} rows={2} maxLength={300} value={s.pickupDetails} onChange={(e) => set("pickupDetails", e.target.value)} />
        </Labeled>
        <Check label="Proposer la livraison à domicile" checked={s.shippingEnabled} onChange={(v) => set("shippingEnabled", v)} />
        <Labeled label="Frais de livraison (€)" hint="0 = offerts.">
          {input(fee, (v) => { setFee(v); setSaved(false); }, { inputMode: "decimal" })}
        </Labeled>
        <Labeled label="Délai annoncé aux clients" hint="Affiché tel quel. À confirmer avec le fournisseur." className="sm:col-span-2">
          {input(s.deliveryEstimate, (v) => set("deliveryEstimate", v))}
        </Labeled>
      </Group>

      <Group title="Contact">
        <Labeled label="E-mail de contact (public)">{input(s.contactEmail, (v) => set("contactEmail", v), { type: "email" })}</Labeled>
        <Labeled label="Téléphone de contact (public)">{input(s.contactPhone, (v) => set("contactPhone", v))}</Labeled>
        <Labeled label="E-mail de notification" hint="Reçoit chaque nouvelle commande payée. Jamais affiché.">
          {input(s.notificationEmail, (v) => set("notificationEmail", v), { type: "email" })}
        </Labeled>
      </Group>

      <Group title="Informations légales du vendeur" note="Affichées dans les mentions légales et les CGV. Un champ vide y apparaît « à compléter ».">
        <Labeled label="Nom commercial">{input(s.legal.sellerName, (v) => legal("sellerName", v))}</Labeled>
        <Labeled label="Forme juridique">{input(s.legal.legalForm, (v) => legal("legalForm", v))}</Labeled>
        <Labeled label="Nom du responsable">{input(s.legal.ownerName, (v) => legal("ownerName", v))}</Labeled>
        <Labeled label="SIRET">{input(s.legal.siret, (v) => legal("siret", v), { inputMode: "numeric" })}</Labeled>
        <Labeled label="Adresse" className="sm:col-span-2">
          <textarea className={area} rows={2} value={s.legal.address} onChange={(e) => legal("address", e.target.value)} />
        </Labeled>
        <Labeled label="E-mail">{input(s.legal.email, (v) => legal("email", v), { type: "email" })}</Labeled>
        <Labeled label="Téléphone">{input(s.legal.phone, (v) => legal("phone", v))}</Labeled>
        <Labeled label="TVA" hint="Numéro, ou mention de franchise applicable.">{input(s.legal.vat, (v) => legal("vat", v))}</Labeled>
        <Labeled label="Médiateur de la consommation" hint="Nom, adresse postale et site internet." className="sm:col-span-2">
          <textarea className={area} rows={3} value={s.legal.mediator} onChange={(e) => legal("mediator", e.target.value)} />
        </Labeled>
      </Group>

      <p className="text-sm text-bone-dim">
        La commission du club se règle sur chaque produit, dans l&apos;onglet Produits.
      </p>
      <div className="space-y-4">
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center gap-4">
          <Button type="submit" className="rounded-md" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Enregistrer
          </Button>
          <span role="status" className="text-sm font-semibold text-forest-bright">
            {saved && !error ? "Paramètres enregistrés." : ""}
          </span>
        </div>
      </div>
    </form>
  );
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="font-heading text-lg font-extrabold uppercase text-bone">{title}</legend>
      {note && <p className="mt-1 text-sm text-bone-dim">{note}</p>}
      <div className="mt-5 grid gap-5 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2.5 text-sm font-semibold text-bone sm:col-span-2">
      <input type="checkbox" className="h-4 w-4 accent-gold" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function ImageField({
  label,
  hint,
  value,
  onChange,
  onError,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  onError: (message: string | null) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function upload(f: File) {
    setBusy(true);
    onError(null);
    try {
      const form = new FormData();
      form.append("file", f);
      const res = await fetch("/api/admin/upload", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (data.url) onChange(data.url);
      else
        onError(
          data.error === "blob_not_configured"
            ? "L'envoi d'images demande Vercel Blob (BLOB_READ_WRITE_TOKEN)."
            : "L'image n'a pas pu être envoyée (JPG, PNG ou WebP, 4 Mo maximum).",
        );
    } catch {
      onError("Envoi interrompu. Réessaie.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <Labeled label={label} hint={hint}>
        <input className={field} value={value} onChange={(e) => onChange(e.target.value)} />
      </Labeled>
      <div className="mt-2 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={value || "/logo.png"} alt="" className="h-14 w-14 bg-ink-600 object-contain" />
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload(f);
            e.target.value = "";
          }}
        />
        <Button size="sm" variant="outline" type="button" className="rounded-md" disabled={busy} onClick={() => file.current?.click()}>
          {busy && <Loader2 className="animate-spin" />} Envoyer une image
        </Button>
      </div>
    </div>
  );
}
