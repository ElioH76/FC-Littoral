"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { cleanPrintName } from "@/lib/store/format";
import { PRINT_NAME_MAX, type OrderItem, type StoreOrder } from "@/lib/store/types";

/** Modèle proposé pour un échange : même prix que l'article payé. */
export interface SwapOption {
  id: string;
  name: string;
  sizes: string[];
  personalization: boolean;
}

/** Corrige un article payé : modèle, taille, flocage. Le montant ne change pas. */
export function ChangeItemForm({
  orderId,
  item,
  productId,
  options,
}: {
  orderId: string;
  item: OrderItem;
  productId: string;
  options: SwapOption[];
}) {
  const { run, busy, error } = useAdminAction();
  const [open, setOpen] = useState(false);
  const max = item.quantity - item.refundedQuantity;
  const [product, setProduct] = useState(productId);
  const [size, setSize] = useState(item.size);
  const [printName, setPrintName] = useState(item.printName);
  const [printNumber, setPrintNumber] = useState(item.printNumber);
  const [quantity, setQuantity] = useState(max);
  const [notify, setNotify] = useState(true);

  const chosen = options.find((o) => o.id === product);
  const sizes = chosen?.sizes ?? [];
  const canPrint = Boolean(chosen?.personalization || item.printName || item.printNumber);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 text-sm font-bold text-gold-bright underline underline-offset-4"
      >
        Modifier<span className="sr-only"> {item.name}, {item.size}</span>
      </button>
    );
  }
  return (
    <form
      className="mt-3 space-y-4 border border-white/15 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run("change-item", {
          orderId, itemId: item.id, quantity, productId: product, size, printName, printNumber, notify,
        });
        if (ok) setOpen(false);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Modèle" hint="Seuls les modèles au même prix sont proposés." className="sm:col-span-2">
          <select
            className={field}
            value={product}
            onChange={(e) => {
              const next = options.find((o) => o.id === e.target.value);
              setProduct(e.target.value);
              if (next && !next.sizes.includes(size)) setSize(next.sizes[0] ?? "");
              if (next && !next.personalization) {
                setPrintName("");
                setPrintNumber("");
              }
            }}
          >
            {!chosen && <option value={product}>{item.name} (retiré du catalogue)</option>}
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Labeled>
        <Labeled label="Taille">
          <select className={field} value={size} onChange={(e) => setSize(e.target.value)}>
            {!sizes.includes(size) && <option value={size}>{size}</option>}
            {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Labeled>
        {max > 1 && (
          <Labeled label="Exemplaires à modifier">
            <select className={field} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))}>
              {Array.from({ length: max }, (_, n) => (
                <option key={n + 1} value={n + 1}>{n + 1} sur {max}</option>
              ))}
            </select>
          </Labeled>
        )}
        {canPrint && (
          <>
            <Labeled label="Nom floqué" className="sm:col-start-1">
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
      </div>
      <label className="flex items-center gap-2.5 text-sm text-bone">
        <input type="checkbox" className="h-4 w-4 accent-gold" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
        Envoyer le nouveau récapitulatif au client
      </label>
      <ErrorText>{error}</ErrorText>
      <Buttons busy={busy} label="Enregistrer" onCancel={() => setOpen(false)} />
    </form>
  );
}

/** Corrige les coordonnées du client et l'adresse de livraison. */
export function ContactForm({ order }: { order: StoreOrder }) {
  const { run, busy, error } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({
    firstName: order.firstName,
    lastName: order.lastName,
    email: order.email,
    phone: order.phone,
  });
  const [a, setA] = useState(order.address ?? { line1: "", line2: "", postalCode: "", city: "" });
  if (!open) {
    return (
      <Button variant="outline" size="sm" className="rounded-md" onClick={() => setOpen(true)}>
        Modifier les coordonnées
      </Button>
    );
  }
  const person = (key: keyof typeof c, label: string, type = "text") => (
    <Labeled label={label}>
      <input className={field} type={type} required value={c[key]} onChange={(e) => setC({ ...c, [key]: e.target.value })} />
    </Labeled>
  );
  const place = (key: keyof typeof a, label: string, required = true) => (
    <Labeled label={label}>
      <input className={field} required={required} value={a[key]} onChange={(e) => setA({ ...a, [key]: e.target.value })} />
    </Labeled>
  );
  return (
    <form
      className="space-y-4 border border-white/15 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const address = order.deliveryMode === "shipping" ? a : null;
        if (await run("change-contact", { orderId: order.id, customer: c, address })) setOpen(false);
      }}
    >
      {person("firstName", "Prénom")}
      {person("lastName", "Nom")}
      {person("email", "E-mail", "email")}
      {person("phone", "Téléphone", "tel")}
      {order.deliveryMode === "shipping" && (
        <>
          {place("line1", "Adresse")}
          {place("line2", "Complément", false)}
          {place("postalCode", "Code postal")}
          {place("city", "Ville")}
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <Buttons busy={busy} label="Enregistrer" onCancel={() => setOpen(false)} />
    </form>
  );
}

function Buttons({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" size="sm" className="rounded-md" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} {label}
      </Button>
      <Button type="button" size="sm" variant="outline" className="rounded-md" disabled={busy} onClick={onCancel}>
        Annuler
      </Button>
    </div>
  );
}
