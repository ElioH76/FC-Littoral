"use client";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, Plus, Upload, X } from "lucide-react";

import { ErrorText, Labeled, area, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { shirtSizes } from "@/data/tailles";
import { centsToInput, formatCents, parseEuros } from "@/lib/store/format";
import { CATEGORIES, ONE_SIZE, type AdminProduct } from "@/lib/store/types";
import type { ProductCategory } from "@/types";

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

type Draft = {
  id: string | null;
  name: string;
  slug: string;
  reference: string;
  description: string;
  category: ProductCategory;
  price: string;
  commission: string;
  images: string[];
  personalization: boolean;
  maxQuantity: string;
  active: boolean;
  sort: string;
  sizes: { label: string; max: string }[];
};

function toDraft(p: AdminProduct | null, sort: number): Draft {
  if (!p) {
    return {
      id: null, name: "", slug: "", reference: "", description: "", category: "Maillots",
      price: "", commission: "5", images: [], personalization: false, maxQuantity: "",
      active: false, sort: String(sort), sizes: ["S", "M", "L", "XL"].map((label) => ({ label, max: "" })),
    };
  }
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    reference: p.reference,
    description: p.description,
    category: p.category,
    price: centsToInput(p.priceCents),
    commission: centsToInput(p.commissionCents),
    images: p.images,
    personalization: p.personalization,
    maxQuantity: p.maxQuantity == null ? "" : String(p.maxQuantity),
    active: p.active,
    sort: String(p.sort),
    sizes: p.sizes
      .filter((s) => s.label !== ONE_SIZE)
      .map((s) => ({ label: s.label, max: s.maxQuantity == null ? "" : String(s.maxQuantity) })),
  };
}

/** Quantité saisie : vide = illimité, NaN = saisie invalide. */
const toQty = (s: string): number | null =>
  s.trim() === "" ? null : /^\d+$/.test(s.trim()) ? Number(s) : NaN;

function toPayload(d: Draft): Record<string, unknown> | string {
  const priceCents = parseEuros(d.price);
  const commissionCents = parseEuros(d.commission);
  if (priceCents == null || Number.isNaN(priceCents)) return "Indique un prix valide, par exemple 35 ou 35,50.";
  if (Number.isNaN(commissionCents)) return "Commission invalide.";
  const sizes = d.sizes
    .filter((s) => s.label.trim())
    .map((s) => ({ label: s.label.trim(), maxQuantity: toQty(s.max) }));
  const maxQuantity = toQty(d.maxQuantity);
  if (Number.isNaN(maxQuantity) || sizes.some((s) => Number.isNaN(s.maxQuantity))) {
    return "Les quantités maximales doivent être des nombres entiers (ou vides).";
  }
  return {
    id: d.id,
    name: d.name,
    slug: d.slug || slugify(d.name),
    reference: d.reference,
    description: d.description,
    category: d.category,
    priceCents,
    commissionCents,
    images: d.images,
    personalization: d.personalization,
    maxQuantity,
    active: d.active,
    sort: Number.parseInt(d.sort, 10) || 0,
    sizes,
  };
}

export function ProductsManager({ products }: { products: AdminProduct[] }) {
  const { run, busy, error } = useAdminAction();
  const [editing, setEditing] = useState<Draft | null>(null);

  if (editing) return <Editor initial={editing} onClose={() => setEditing(null)} />;

  return (
    <div className="space-y-5">
      <Button className="rounded-md" onClick={() => setEditing(toDraft(null, products.length))}>
        <Plus /> Ajouter un produit
      </Button>
      <ErrorText>{error}</ErrorText>
      <ul className="divide-y divide-white/10 border-y border-white/10">
        {products.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.images[0] ?? "/logo.png"} alt="" className="h-16 w-14 bg-ink-600 object-contain" />
            <div className="min-w-[190px] flex-1">
              <p className="font-bold text-bone">{p.name}</p>
              <p className="text-sm text-bone-dim">
                {p.reference}, {p.soldQuantity} vendu{p.soldQuantity > 1 ? "s" : ""}
                {p.remaining != null && `, reste ${p.remaining}`}
              </p>
            </div>
            <div className="w-40 text-sm">
              <p className="font-bold text-bone">{formatCents(p.priceCents)}</p>
              <p className={p.commissionCents == null ? "text-gold-bright" : "text-bone-dim"}>
                {p.commissionCents == null
                  ? "Commission à définir"
                  : `Commission ${formatCents(p.commissionCents)}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                aria-pressed={p.active}
                onClick={() => {
                  const payload = toPayload({ ...toDraft(p, p.sort), active: !p.active });
                  if (typeof payload !== "string") run("save-product", payload);
                }}
                className={`h-10 rounded-md border px-3.5 text-sm font-bold disabled:opacity-50 ${
                  p.active ? "border-forest bg-forest text-white" : "border-white/20 text-bone-dim"
                }`}
              >
                {p.active ? "En vente" : "Désactivé"}
              </button>
              <Button size="sm" variant="outline" className="rounded-md" onClick={() => setEditing(toDraft(p, p.sort))}>
                Modifier
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-md border-red-400/40 text-red-200 hover:border-red-400 hover:text-red-100"
                disabled={busy}
                onClick={() => {
                  if (confirm(`Supprimer « ${p.name} » du catalogue ? Les commandes déjà passées sont conservées.`)) {
                    run("delete-product", { id: p.id });
                  }
                }}
              >
                Supprimer
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {products.length === 0 && <p className="text-bone-dim">Aucun produit pour le moment.</p>}
    </div>
  );
}

function Editor({ initial, onClose }: { initial: Draft; onClose: () => void }) {
  const { run, busy, error, setError } = useAdminAction();
  const [d, setD] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [imagePath, setImagePath] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((p) => ({ ...p, [key]: value }));

  async function upload(files: FileList) {
    setUploading(true);
    setError(null);
    try {
      for (const f of Array.from(files)) {
        const form = new FormData();
        form.append("file", f);
        const res = await fetch("/api/admin/upload", { method: "POST", body: form });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          setError(
            data.error === "blob_not_configured"
              ? "L'envoi de photos demande Vercel Blob (BLOB_READ_WRITE_TOKEN). En local, indique le chemin d'une image du site."
              : `« ${f.name} » n'a pas pu être envoyée (JPG, PNG ou WebP, 4 Mo maximum).`,
          );
          return;
        }
        const { url } = data;
        setD((p) => ({ ...p, images: [...p.images, url] }));
      }
    } catch {
      setError("Envoi interrompu. Réessaie.");
    } finally {
      setUploading(false);
    }
  }

  function move(index: number, by: number) {
    const images = [...d.images];
    const [img] = images.splice(index, 1);
    images.splice(index + by, 0, img);
    set("images", images);
  }

  async function save() {
    const payload = toPayload(d);
    if (typeof payload === "string") return setError(payload);
    if (await run("save-product", payload)) onClose();
  }

  const iconBtn =
    "flex h-7 w-7 items-center justify-center bg-ink/90 text-bone hover:text-gold-bright disabled:opacity-30";
  return (
    <div className="max-w-3xl space-y-8">
      <h2 className="text-xl font-extrabold text-bone">
        {d.id ? `Modifier « ${initial.name} »` : "Nouveau produit"}
      </h2>

      <div className="grid gap-5 sm:grid-cols-2">
        <Labeled label="Nom">
          <input
            className={field}
            value={d.name}
            onChange={(e) => {
              const name = e.target.value;
              setD((p) => ({
                ...p,
                name,
                // Tant que le produit n'existe pas, l'adresse et la référence suivent le nom.
                ...(p.id ? {} : { slug: slugify(name), reference: name ? `FCL-${slugify(name).toUpperCase()}` : "" }),
              }));
            }}
          />
        </Labeled>
        <Labeled label="Référence interne" hint="Transmise au fournisseur dans l'export.">
          <input className={field} value={d.reference} onChange={(e) => set("reference", e.target.value)} />
        </Labeled>
        <Labeled label="Prix TTC (€)">
          <input className={field} inputMode="decimal" value={d.price} onChange={(e) => set("price", e.target.value)} />
        </Labeled>
        <Labeled label="Commission FC Littoral (€ par article)" hint="Vide = à définir, comptée 0 €. S'applique aux prochaines commandes.">
          <input className={field} inputMode="decimal" value={d.commission} onChange={(e) => set("commission", e.target.value)} />
        </Labeled>
        <Labeled label="Catégorie">
          <select className={field} value={d.category} onChange={(e) => set("category", e.target.value as ProductCategory)}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Labeled>
        <Labeled label="Adresse de la page" hint={`/boutique/${d.slug || "…"}`}>
          <input className={field} value={d.slug} onChange={(e) => set("slug", e.target.value.toLowerCase())} />
        </Labeled>
      </div>
      <Labeled label="Description">
        <textarea className={area} rows={4} maxLength={2000} value={d.description} onChange={(e) => set("description", e.target.value)} />
      </Labeled>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-bone">Photos (la première est la principale)</legend>
        <div className="flex flex-wrap gap-3">
          {d.images.map((src, i) => (
            <div key={`${src}-${i}`} className="relative h-36 w-28 border border-white/15 bg-ink-600">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={`Photo ${i + 1}`} className="h-full w-full object-contain" />
              <div className="absolute inset-x-0 bottom-0 flex justify-between">
                <button type="button" className={iconBtn} aria-label="Reculer la photo" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button type="button" className={iconBtn} aria-label="Retirer la photo" onClick={() => set("images", d.images.filter((_, n) => n !== i))}>
                  <X className="h-3.5 w-3.5" />
                </button>
                <button type="button" className={iconBtn} aria-label="Avancer la photo" disabled={i === d.images.length - 1} onClick={() => move(i, 1)}>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={file}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) upload(e.target.files);
              e.target.value = "";
            }}
          />
          <Button size="sm" variant="outline" className="rounded-md" disabled={uploading} onClick={() => file.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />} Envoyer des photos
          </Button>
          <span className="text-sm text-bone-dim">ou</span>
          <input
            className={`${field} max-w-64`}
            value={imagePath}
            placeholder="/boutique/photo.webp"
            aria-label="Chemin d'une image du site"
            onChange={(e) => setImagePath(e.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            className="rounded-md"
            disabled={!imagePath.trim()}
            onClick={() => {
              set("images", [...d.images, imagePath.trim()]);
              setImagePath("");
            }}
          >
            Ajouter
          </Button>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-bone">Tailles et quantités maximales</legend>
        <p className="mb-3 text-sm text-bone-dim">Aucune taille = taille unique. Quantité vide = illimitée.</p>
        <div className="grid max-w-md gap-2">
          {d.sizes.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_44px] gap-2">
              <input
                className={field}
                aria-label={`Taille ${i + 1}`}
                placeholder="Taille"
                value={s.label}
                onChange={(e) => set("sizes", d.sizes.map((x, n) => (n === i ? { ...x, label: e.target.value } : x)))}
              />
              <input
                className={field}
                aria-label={`Quantité maximale de la taille ${s.label}`}
                inputMode="numeric"
                placeholder="Illimitée"
                value={s.max}
                onChange={(e) => set("sizes", d.sizes.map((x, n) => (n === i ? { ...x, max: e.target.value } : x)))}
              />
              <button
                type="button"
                aria-label={`Retirer la taille ${s.label}`}
                className="flex h-11 items-center justify-center text-bone-dim hover:text-red-200"
                onClick={() => set("sizes", d.sizes.filter((_, n) => n !== i))}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <Button size="sm" variant="outline" className="w-fit rounded-md" onClick={() => set("sizes", [...d.sizes, { label: "", max: "" }])}>
            <Plus /> Ajouter une taille
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-auto w-fit whitespace-normal rounded-md py-2"
            onClick={() =>
              set("sizes", shirtSizes.map((label) => ({
                label,
                max: d.sizes.find((s) => s.label === label)?.max ?? "",
              })))
            }
          >
            Mettre les tailles maillot du fournisseur
          </Button>
          <p className="text-sm text-bone-dim">
            Remplace la liste ci-dessus. Retire ensuite celles que tu ne vends pas, puis enregistre.
            Le tableau des tailles de la fiche suit cette liste.
          </p>
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Labeled label="Quantité maximale, toutes tailles" hint="Vide = illimitée.">
          <input className={field} inputMode="numeric" value={d.maxQuantity} onChange={(e) => set("maxQuantity", e.target.value)} />
        </Labeled>
        <Labeled label="Ordre d'affichage">
          <input className={field} inputMode="numeric" value={d.sort} onChange={(e) => set("sort", e.target.value)} />
        </Labeled>
      </div>
      <div className="space-y-3 text-sm text-bone">
        <label className="flex items-center gap-2.5">
          <input type="checkbox" className="h-4 w-4 accent-gold" checked={d.personalization} onChange={(e) => set("personalization", e.target.checked)} />
          Flocage au dos obligatoire : nom, numéro ou les deux
        </label>
        <label className="flex items-center gap-2.5">
          <input type="checkbox" className="h-4 w-4 accent-gold" checked={d.active} onChange={(e) => set("active", e.target.checked)} />
          En vente (visible dans la boutique)
        </label>
      </div>

      <ErrorText>{error}</ErrorText>
      <div className="flex gap-3">
        <Button className="rounded-md" disabled={busy || uploading} onClick={save}>
          {busy && <Loader2 className="animate-spin" />} Enregistrer
        </Button>
        <Button variant="outline" className="rounded-md" disabled={busy} onClick={onClose}>
          Annuler
        </Button>
      </div>
    </div>
  );
}
