import "server-only";

import { createHmac } from "node:crypto";

import { audit, db, storeConfigured } from "@/lib/store/db";

/**
 * Frein aux essais de mot de passe : l'admin donne accès aux coordonnées des
 * clients. Les essais ratés sont comptés dans le journal de la boutique, par adresse
 * (jamais enregistrée en clair).
 */
const ACTION = "connexion.echec";
const MAX_FAILURES = 8;
const WINDOW = "15 minutes";

/** Empreinte de l'adresse du visiteur ; une box IPv6 compte pour une seule adresse. */
function visitor(req: Request): string {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "inconnue";
  const network = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  return createHmac("sha256", process.env.ADMIN_PASSWORD ?? "").update(network).digest("hex").slice(0, 24);
}

/**
 * Compte cet essai, puis dit s'il est permis. L'essai est enregistré AVANT de
 * vérifier le mot de passe : une rafale simultanée ne passe pas entre les mailles.
 * Base indisponible : on laisse passer, le mot de passe protège toujours.
 */
export async function allowAttempt(req: Request): Promise<boolean> {
  if (!storeConfigured()) return true;
  try {
    const base = await db();
    const who = visitor(req);
    const recent = async () => {
      const [row] = await base.query(
        `SELECT count(*)::int AS n FROM audit_log
         WHERE action = $1 AND detail->>'visiteur' = $2 AND created_at > now() - $3::interval`,
        [ACTION, who, WINDOW],
      );
      return row.n as number;
    };
    if ((await recent()) >= MAX_FAILURES) return false;
    await audit(base, "systeme", ACTION, { visiteur: who });
    return (await recent()) <= MAX_FAILURES;
  } catch (e) {
    console.error("[admin] contrôle des essais impossible:", e instanceof Error ? e.message : e);
    return true;
  }
}

/** Connexion réussie : ses essais sont oubliés, comme tous ceux de plus d'un jour. */
export async function forgetAttempts(req: Request): Promise<void> {
  if (!storeConfigured()) return;
  try {
    await (await db()).query(
      `DELETE FROM audit_log WHERE action = $1
         AND (detail->>'visiteur' = $2 OR created_at < now() - interval '1 day')`,
      [ACTION, visitor(req)],
    );
  } catch (e) {
    console.error("[admin] essais non effacés:", e instanceof Error ? e.message : e);
  }
}
