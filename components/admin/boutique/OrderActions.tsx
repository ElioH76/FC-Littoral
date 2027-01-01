"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, area, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import { formatCents, parseEuros } from "@/lib/store/format";
import {
  DELIVERY_LABELS,
  PREP_LABELS,
  type DeliveryStatus,
  type PrepStatus,
  type StoreOrder,
} from "@/lib/store/types";

export function StatusForm({ order }: { order: StoreOrder }) {
  const { run, busy, error } = useAdminAction();
  const save = (patch: { prepStatus?: PrepStatus; deliveryStatus?: DeliveryStatus }) => {
    const told = patch.prepStatus === "en_preparation" || patch.deliveryStatus === "expediee" || patch.deliveryStatus === "disponible";
    if (told && !confirm("Le client sera prévenu par e-mail, s'il ne l'a pas déjà été pour cette étape. Continuer ?")) return;
    run("order-status", {
      id: order.id,
      prepStatus: order.prepStatus,
      deliveryStatus: order.deliveryStatus,
      ...patch,
    });
  };
  // Une commande livrée à domicile ne passe pas par le stade.
  const deliveries = Object.entries(DELIVERY_LABELS).filter(
    ([v]) => v !== "disponible" || order.deliveryMode === "pickup",
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Préparation">
          <select
            className={field}
            value={order.prepStatus}
            disabled={busy}
            onChange={(e) => save({ prepStatus: e.target.value as PrepStatus })}
          >
            {Object.entries(PREP_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Livraison">
          <select
            className={field}
            value={order.deliveryStatus}
            disabled={busy}
            onChange={(e) => save({ deliveryStatus: e.target.value as DeliveryStatus })}
          >
            {deliveries.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Labeled>
      </div>
      <p className="text-sm text-bone-dim">
        « En production », « Expédiée » et « À retirer au stade » envoient aussitôt un e-mail au
        client, une seule fois par étape.
      </p>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Remboursement total, par article, ou d'un montant libre. */
export function RefundForm({ order }: { order: StoreOrder }) {
  const { run, busy, error, setError } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(true);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [extra, setExtra] = useState("");
  const [reason, setReason] = useState("");
  // Conservé jusqu'à la réussite : un renvoi ne crée pas un second remboursement.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const left = order.totalCents - order.refundedCents;
  const extraCents = parseEuros(extra) ?? 0;
  const itemsCents = order.items.reduce(
    (n, i) => n + (quantities[i.id] ?? 0) * i.unitPriceCents,
    0,
  );
  const amount = full ? left : itemsCents + extraCents;
  const lostCommission = order.items.reduce(
    (n, i) =>
      n + (full ? i.quantity - i.refundedQuantity : (quantities[i.id] ?? 0)) * i.commissionCents,
    0,
  );

  // Toute modification est une nouvelle demande.
  function edit(change: () => void) {
    change();
    setRequestId(crypto.randomUUID());
  }

  async function submit() {
    if (Number.isNaN(amount) || amount <= 0) return setError("Indique un montant à rembourser.");
    if (amount > left) return setError(`Il ne reste que ${formatCents(left)} à rembourser.`);
    if (!confirm(`Rembourser ${formatCents(amount)} à ${order.firstName} ${order.lastName} via Stripe ? Cette opération est définitive.`)) return;
    const ok = await run("refund", {
      orderId: order.id,
      requestId,
      full,
      items: full
        ? []
        : Object.entries(quantities)
            .filter(([, q]) => q > 0)
            .map(([id, quantity]) => ({ id, quantity })),
      extraCents: full ? 0 : extraCents,
      reason,
    });
    if (ok) {
      setOpen(false);
      setQuantities({});
      setExtra("");
      setReason("");
      setFull(true);
      setRequestId(crypto.randomUUID());
    }
  }

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="rounded-md" onClick={() => setOpen(true)}>
        Rembourser
      </Button>
    );
  }
  return (
    <div className="space-y-5 border border-white/15 p-4 sm:p-5">
      <fieldset className="space-y-2.5 text-sm text-bone">
        <legend className="sr-only">Type de remboursement</legend>
        <label className="flex items-center gap-2.5">
          <input type="radio" className="accent-gold" checked={full} onChange={() => edit(() => setFull(true))} />
          Tout ce qui reste : {formatCents(left)}
        </label>
        <label className="flex items-center gap-2.5">
          <input type="radio" className="accent-gold" checked={!full} onChange={() => edit(() => setFull(false))} />
          Une partie seulement
        </label>
      </fieldset>
      {!full && (
        <div className="space-y-3">
          {order.items.map((i) => {
            const max = i.quantity - i.refundedQuantity;
            return (
              <label key={i.id} className="flex items-center justify-between gap-4 text-sm text-bone">
                <span>
                  {i.name} <span className="text-bone-dim">{i.size}, {formatCents(i.unitPriceCents)}</span>
                </span>
                <span className="w-20 shrink-0">
                <select
                  className={field}
                  value={quantities[i.id] ?? 0}
                  disabled={max === 0}
                  onChange={(e) =>
                    edit(() => setQuantities((q) => ({ ...q, [i.id]: Number(e.target.value) })))
                  }
                >
                  {Array.from({ length: max + 1 }, (_, n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
                </span>
              </label>
            );
          })}
          <Labeled
            label="Montant libre (€)"
            hint="Livraison ou geste commercial. Ne change pas la commission du club."
          >
            <input
              className={field}
              inputMode="decimal"
              value={extra}
              onChange={(e) => edit(() => setExtra(e.target.value))}
            />
          </Labeled>
        </div>
      )}
      <Labeled label="Motif (interne)">
        <textarea className={area} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Labeled>
      <p className="text-sm text-bone-dim">
        Commission du club réduite de{" "}
        <strong className="text-bone">{formatCents(lostCommission)}</strong>.
      </p>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-3">
        <Button size="sm" className="rounded-md" disabled={busy} onClick={submit}>
          {busy && <Loader2 className="animate-spin" />}
          Rembourser {Number.isNaN(amount) ? "" : formatCents(Math.max(0, amount))}
        </Button>
        <Button size="sm" variant="outline" className="rounded-md" disabled={busy} onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </div>
  );
}

/** Bouton d'action simple, avec confirmation facultative. */
export function ActionButton({
  action,
  id,
  label,
  confirmText,
}: {
  action: string;
  id: string;
  label: string;
  confirmText?: string;
}) {
  const { run, busy, error } = useAdminAction();
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        size="sm"
        className="rounded-md"
        disabled={busy}
        onClick={() => {
          if (!confirmText || confirm(confirmText)) run(action, { id });
        }}
      >
        {busy && <Loader2 className="animate-spin" />}
        {label}
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** Suppression définitive d'une commande remboursée : le numéro doit être retapé. */
export function DeleteOrderForm({ id, number }: { id: string; number: string }) {
  const { run, busy, error } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");

  if (!open) {
    return (
      <Button variant="outline" size="sm" className="rounded-md" onClick={() => setOpen(true)}>
        Supprimer la commande
      </Button>
    );
  }
  return (
    <form
      className="space-y-4 border border-red-400/50 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        // Rechargement complet : la page de cette commande n'existe plus.
        if (await run("delete-order", { id, number: typed })) window.location.replace("/admin/boutique/commandes");
      }}
    >
      <p className="text-sm text-bone-dim">
        La commande, ses e-mails et les données du client disparaissent définitivement du site. Le
        paiement et le remboursement restent visibles dans Stripe.
      </p>
      <Labeled label={`Tape ${number} pour confirmer`}>
        <input className={field} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
      </Labeled>
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          size="sm"
          className="rounded-md"
          disabled={busy || typed.trim().toUpperCase() !== number}
        >
          {busy && <Loader2 className="animate-spin" />}
          Supprimer définitivement
        </Button>
        <Button type="button" size="sm" variant="outline" className="rounded-md" disabled={busy} onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
