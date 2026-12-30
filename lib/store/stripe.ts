import "server-only";

import Stripe from "stripe";

import { SITE_URL } from "@/lib/seo";
import { StoreError } from "@/lib/store/errors";

/** Site public (fc-littoral.fr), par opposition au site de dev et au local. */
export const IS_PUBLIC_SITE = process.env.VERCEL_ENV === "production";

/**
 * TEST par défaut. Les paiements réels demandent DEUX conditions :
 *  - `STORE_PAYMENTS` vaut exactement « live » (interrupteur posé à la main) ;
 *  - le code tourne sur le site public. Le site de dev et le local ne peuvent
 *    donc jamais encaisser, même mal configurés.
 * La clé Stripe doit en plus être du même mode, dans les deux sens : une clé de
 * test sur la vraie boutique validerait des commandes jamais payées.
 */
export const STORE_MODE: "test" | "live" =
  IS_PUBLIC_SITE && process.env.STORE_PAYMENTS === "live" ? "live" : "test";

const KEY = STORE_MODE === "live" ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/;

export function stripeStatus(): "ready" | "missing" | "wrong_mode" | "no_webhook" {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key) return "missing";
  if (!KEY.test(key)) return "wrong_mode";
  // En réel, encaisser sans pouvoir confirmer la commande serait pire que refuser.
  if (STORE_MODE === "live" && !process.env.STRIPE_WEBHOOK_SECRET) return "no_webhook";
  return "ready";
}

let client: Stripe | null = null;

export function stripe(): Stripe {
  const status = stripeStatus();
  if (status !== "ready") {
    console.error(`[boutique] Stripe indisponible (${status}), boutique en mode ${STORE_MODE}.`);
    throw new StoreError(
      "stripe_unavailable",
      "Le paiement en ligne n'est pas encore configuré. Réessayez plus tard.",
      503,
    );
  }
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY!, {
      maxNetworkRetries: 2,
      timeout: 15_000,
      ...localApi(),
    });
  }
  return client;
}

/** Tests automatisés : faux serveur Stripe, accepté sur cette machine uniquement. */
function localApi(): Partial<ConstructorParameters<typeof Stripe>[1] & object> {
  const port = process.env.STRIPE_MOCK_PORT;
  if (!port || process.env.NODE_ENV === "production") return {};
  return { host: "127.0.0.1", port, protocol: "http" };
}

/** Adresse publique du site, pour les retours de paiement. */
export function baseUrl(req: Request): string {
  if (process.env.STORE_BASE_URL) return process.env.STORE_BASE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production") return SITE_URL;
  // Site de dev : revenir à l'adresse de départ. L'accès partagé d'un testeur ne
  // vaut que pour elle ; une autre adresse lui demanderait un compte Vercel.
  const host = req.headers.get("host");
  if (host && host === process.env.VERCEL_URL) return `https://${host}`;
  if (process.env.VERCEL_BRANCH_URL) return `https://${process.env.VERCEL_BRANCH_URL}`;
  return new URL(req.url).origin;
}
