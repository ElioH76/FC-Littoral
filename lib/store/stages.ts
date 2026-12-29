import "server-only";

import { z } from "zod";

import { readSettings } from "@/lib/store/catalog";
import { audit, db, type Queryable, type Row } from "@/lib/store/db";
import { deliverQueued, queueStageEmail, type DeliveryReport } from "@/lib/store/emails";
import { StoreError } from "@/lib/store/errors";
import { saleState } from "@/lib/store/format";
import { getOrder } from "@/lib/store/orders";
import { SCHEMA_SQL } from "@/lib/store/schema";
import { STORE_MODE } from "@/lib/store/stripe";
import { STAGES, type DeliveryStatus, type PrepStatus, type Stage } from "@/lib/store/types";

/**
 * Avancement des commandes : en production, expédiée, à retirer au stade.
 * Chaque étape prévient le client une seule fois (clé unique commande + type).
 */

/** Commandes concernées par chaque étape, et ce qu'elle change. */
const RULES: Record<Stage, { from: string; set: string }> = {
  production: {
    from: "prep_status = 'a_preparer' AND delivery_status = 'en_attente'",
    set: "prep_status = 'en_preparation'",
  },
  expedition: {
    from: "prep_status <> 'a_preparer' AND delivery_status = 'en_attente'",
    set: "prep_status = 'prete', delivery_status = 'expediee'",
  },
  retrait: {
    from: "delivery_status = 'expediee' AND delivery_mode = 'pickup'",
    set: "delivery_status = 'disponible'",
  },
};
const LIVE = "mode = $1 AND payment_status IN ('paid','partially_refunded')";

export async function countStages(q: Queryable): Promise<Record<Stage, number>> {
  const [row] = await q.query(
    `SELECT ${STAGES.map((s) => `(COUNT(*) FILTER (WHERE ${RULES[s].from}))::int AS ${s}`).join(", ")}
     FROM orders WHERE ${LIVE}`,
    [STORE_MODE],
  );
  return row as Record<Stage, number>;
}

/** Étape atteinte par un changement manuel sur la fiche, `null` si rien à annoncer. */
export function stageReached(
  before: { prep: PrepStatus; delivery: DeliveryStatus },
  after: { prep: PrepStatus; delivery: DeliveryStatus },
): Stage | null {
  if (after.delivery !== before.delivery) {
    if (after.delivery === "expediee" && before.delivery === "en_attente") return "expedition";
    return after.delivery === "disponible" && before.delivery !== "terminee" ? "retrait" : null;
  }
  return after.delivery === "en_attente" &&
    after.prep === "en_preparation" &&
    before.prep === "a_preparer"
    ? "production"
    : null;
}

let upgraded: Promise<void> | undefined;
/** Met à niveau une base créée avant ces étapes. Une fois par démarrage, sans effet ensuite. */
export function ensureStageSchema(): Promise<void> {
  upgraded ??= db()
    .then((base) => base.exec(SCHEMA_SQL))
    .catch((e) => {
      upgraded = undefined;
      throw e;
    });
  return upgraded;
}

export const advanceSchema = z.object({ stage: z.enum(STAGES) });

/** Fait passer toutes les commandes prêtes à l'étape suivante et prépare leurs e-mails. */
export async function advanceOrders({ stage }: z.infer<typeof advanceSchema>): Promise<{ moved: number }> {
  await ensureStageSchema();
  return (await db()).tx(async (tx) => {
    const settings = await readSettings(tx);
    if (!settings) throw new StoreError("not_found", "Boutique non initialisée.", 404);
    if (stage === "production" && saleState(settings).phase !== "closed") {
      throw new StoreError("still_open", "Ferme d'abord la boutique : de nouvelles commandes peuvent encore arriver.");
    }
    const rows: Row[] = await tx.query(
      `UPDATE orders SET ${RULES[stage].set} WHERE ${LIVE} AND ${RULES[stage].from} RETURNING id`,
      [STORE_MODE],
    );
    for (const { id } of rows) {
      const order = await getOrder(tx, id);
      if (order?.email) await queueStageEmail(tx, order, stage, settings);
      await audit(tx, "admin", `etape.${stage}`, {}, id);
    }
    return { moved: rows.length };
  });
}

export const sendEmailsSchema = z.object({ retry: z.boolean() });

/** Envoie un lot d'e-mails en attente ; l'écran rappelle jusqu'à `remaining = 0`. */
export async function sendEmails({ retry }: z.infer<typeof sendEmailsSchema>): Promise<DeliveryReport> {
  return deliverQueued(retry);
}
