import "server-only";

import { z } from "zod";

import { getFreshSettings } from "@/lib/store/catalog";
import { audit, db } from "@/lib/store/db";
import { deliverEmails, queueWithdrawalEmails } from "@/lib/store/emails";
import { StoreError } from "@/lib/store/errors";
import { hydrateOrders } from "@/lib/store/orders";
import { STORE_MODE } from "@/lib/store/stripe";

/**
 * Rétractation en ligne (Code de la consommation, article L221-21).
 * La déclaration est enregistrée et accusée par e-mail, avec sa date et son
 * heure. Le vendeur rembourse ensuite depuis l'admin : rien n'est automatique.
 */
export const withdrawalSchema = z.object({
  name: z.string().trim().min(1, "Nom : champ obligatoire.").max(120, "Nom : trop long."),
  number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^FCL-\d{1,12}$/, "Numéro de commande : par exemple FCL-1001."),
  email: z.email("Adresse e-mail invalide.").max(200).toLowerCase(),
  items: z.string().trim().max(300, "Articles concernés : 300 caractères maximum.").default(""),
  confirm: z.literal(true, "Confirmez votre rétractation."),
});

export async function declareWithdrawal(
  input: z.infer<typeof withdrawalSchema>,
): Promise<{ declaredAt: string; already: boolean }> {
  const settings = await getFreshSettings();
  const base = await db();
  const result = await base.tx(async (tx) => {
    // Numéro ET e-mail doivent correspondre ; le message ne dit pas lequel est faux.
    const rows = await tx.query(
      `SELECT * FROM orders WHERE number = $1 AND lower(email) = $2 AND mode = $3
         AND paid_at IS NOT NULL FOR UPDATE`,
      [input.number, input.email, STORE_MODE],
    );
    const [order] = await hydrateOrders(tx, rows);
    if (!order) {
      throw new StoreError(
        "not_found",
        "Aucune commande payée ne correspond à ce numéro et à cette adresse e-mail. Vérifiez votre e-mail de confirmation.",
        404,
      );
    }
    const [known] = await tx.query(
      "SELECT created_at FROM audit_log WHERE order_id = $1 AND action = 'retractation.demandee' ORDER BY id LIMIT 1",
      [order.id],
    );
    if (known) {
      return { id: order.id, declaredAt: new Date(known.created_at).toISOString(), already: true };
    }
    const left = order.items.filter((i) => i.quantity > i.refundedQuantity);
    if (left.length === 0) {
      throw new StoreError("refunded", "Cette commande est déjà intégralement remboursée.", 409);
    }
    if (left.every((i) => i.printName || i.printNumber)) {
      throw new StoreError(
        "personalized",
        "Tous les articles de cette commande sont personnalisés : le droit de rétractation ne s'applique pas. En cas de défaut ou d'erreur, écrivez au vendeur.",
        409,
      );
    }
    const declaredAt = new Date().toISOString();
    // Ni nom ni e-mail dans le journal : il survit à l'effacement des données du client.
    await audit(tx, "client", "retractation.demandee", {}, order.id);
    await queueWithdrawalEmails(tx, order, { ...input, declaredAt }, settings);
    return { id: order.id, declaredAt, already: false };
  });
  await deliverEmails(result.id);
  return { declaredAt: result.declaredAt, already: result.already };
}
