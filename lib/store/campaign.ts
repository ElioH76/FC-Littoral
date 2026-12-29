import "server-only";

import { z } from "zod";

import { readSettings } from "@/lib/store/catalog";
import { audit, db, type Queryable } from "@/lib/store/db";
import { StoreError } from "@/lib/store/errors";
import { saleState } from "@/lib/store/format";
import { NOT_ENOUGH_SALES } from "@/lib/store/emails";
import { abandonOrder } from "@/lib/store/orders";
import { refundOrder, resumeRefunds } from "@/lib/store/refunds";
import { STORE_MODE } from "@/lib/store/stripe";

/** Commandes à rembourser si la précommande est annulée : payées et pas encore remises. */
const REFUNDABLE = `mode = $1 AND payment_status IN ('paid','partially_refunded')
  AND delivery_status = 'en_attente' AND refunded_cents < total_cents`;

export async function getRefundable(q: Queryable): Promise<{ count: number; cents: number }> {
  const [row] = await q.query(
    `SELECT COUNT(*)::int AS count, COALESCE(SUM(total_cents - refunded_cents), 0)::int AS cents
     FROM orders WHERE ${REFUNDABLE}`,
    [STORE_MODE],
  );
  return { count: row.count, cents: row.cents };
}

export const cancelCampaignSchema = z.object({
  confirm: z.literal("REMBOURSER", "Tape REMBOURSER pour confirmer."),
  /** Raison annoncée au client. */
  cause: z.enum(["ventes", "autre"]),
  /** Commandes déjà en échec pendant cette opération : ne pas boucler dessus. */
  skip: z.array(z.uuid()).max(1000),
});

export interface CampaignProgress {
  refunded: number;
  failed: { id: string; number: string; error: string }[];
  remaining: number;
  /** Stripe ne répond plus : inutile d'insister maintenant. */
  stopped: boolean;
}

/** Une fonction Vercel gratuite est limitée en durée : on avance par lots courts. */
const BUDGET_MS = 12_000;

/**
 * Rembourse intégralement toutes les commandes en cours. L'écran rappelle cette
 * action jusqu'à `remaining = 0`. Interrompue puis relancée, elle reprend où elle
 * en était : une commande n'est jamais remboursée deux fois.
 */
export async function cancelCampaign(
  input: z.infer<typeof cancelCampaignSchema>,
): Promise<CampaignProgress> {
  const started = Date.now();
  const base = await db();
  const settings = await readSettings(base);
  if (!settings || saleState(settings).phase !== "closed") {
    throw new StoreError("still_open", "Ferme d'abord la boutique : de nouvelles commandes peuvent encore arriver.");
  }

  // Paiements encore ouverts : on les annule pour qu'ils n'aboutissent pas après coup.
  const open = await base.query(
    `SELECT token FROM orders WHERE mode = $1 AND payment_status = 'pending' AND expires_at > now()`,
    [STORE_MODE],
  );
  for (const o of open) await abandonOrder(o.token, "admin");

  const todo = await base.query(
    `SELECT id, number FROM orders WHERE ${REFUNDABLE} AND NOT (id = ANY($2::uuid[])) ORDER BY paid_at`,
    [STORE_MODE, input.skip],
  );
  if (input.skip.length === 0 && todo.length > 0) {
    await audit(base, "admin", "campagne.annulee", { commandes: todo.length });
  }
  const result: CampaignProgress = { refunded: 0, failed: [], remaining: todo.length, stopped: false };
  for (const order of todo) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      // Demande restée sans réponse de Stripe : on la termine au lieu d'en créer une autre.
      await resumeRefunds(order.id);
      const [{ left }] = await base.query(
        `SELECT total_cents - COALESCE((SELECT SUM(amount_cents) FROM refunds
           WHERE order_id = o.id AND status <> 'failed'), 0)::int AS left FROM orders o WHERE id = $1`,
        [order.id],
      );
      if (left > 0) {
        await refundOrder(
          {
            orderId: order.id,
            requestId: crypto.randomUUID(),
            full: true,
            items: [],
            extraCents: 0,
            reason: input.cause === "ventes" ? NOT_ENOUGH_SALES : "Précommande annulée",
          },
          { campaign: true },
        );
      }
      result.refunded++;
    } catch (e) {
      if (!(e instanceof StoreError)) console.error("[boutique] remboursement groupé:", e);
      result.failed.push({
        id: order.id,
        number: order.number,
        error: e instanceof StoreError ? e.message : "Erreur inattendue.",
      });
      if (!(e instanceof StoreError) || e.code === "refund_uncertain") {
        result.stopped = true;
        break;
      }
    }
  }
  result.remaining = todo.length - result.refunded - result.failed.length;
  return result;
}
