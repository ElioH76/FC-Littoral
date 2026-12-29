import { formatCents, printLabel } from "@/lib/store/format";
import { DELIVERY_MODE_LABELS, type StoreOrder } from "@/lib/store/types";

/** Récapitulatif d'une commande (page de confirmation). */
export function OrderSummary({ order }: { order: StoreOrder }) {
  return (
    <div className="border border-white/10 bg-ink-800 p-5 sm:p-6">
      <ul className="divide-y divide-white/10">
        {order.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-4 py-3 first:pt-0">
            <span>
              <span className="block font-semibold text-bone">{i.name}</span>
              <span className="text-sm text-bone-dim">
                {i.size}
                {printLabel(i) && `, flocage ${printLabel(i)}`} × {i.quantity}
              </span>
            </span>
            <span className="shrink-0 text-bone">{formatCents(i.unitPriceCents * i.quantity)}</span>
          </li>
        ))}
        <li className="flex justify-between py-3 text-bone-dim">
          <span>{DELIVERY_MODE_LABELS[order.deliveryMode]}</span>
          <span>{order.shippingCents > 0 ? formatCents(order.shippingCents) : "Gratuit"}</span>
        </li>
      </ul>
      <p className="flex items-baseline justify-between border-t border-white/10 pt-4">
        <span className="font-bold text-bone">Total TTC</span>
        <span className="font-display text-3xl text-gold-bright">{formatCents(order.totalCents)}</span>
      </p>
      {order.refundedCents > 0 && (
        <p className="mt-2 flex justify-between text-sm text-bone-dim">
          <span>Remboursé</span>
          <span>{formatCents(order.refundedCents)}</span>
        </p>
      )}
    </div>
  );
}
