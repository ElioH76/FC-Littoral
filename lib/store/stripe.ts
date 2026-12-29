import "server-only";

import Stripe from "stripe";

import { SITE_URL } from "@/lib/seo";
import { StoreError } from "@/lib/store/errors";

/**
 * Stripe en mode TEST EXCLUSIVEMENT.
 *
 * Le code refuse toute clé qui n'est pas une clé de test : même une clé LIVE
 * collée par erreur dans les variables d'environnement ne peut rien encaisser.
 * Passer en réel demandera une modification volontaire de ce fichier.
 */
export const STORE_MODE = "test" as const;

const TEST_KEY = /^(sk|rk)_test_/;

export function stripeStatus(): "ready" | "missing" | "live_refused" {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key) return "missing";
  return TEST_KEY.test(key) ? "ready" : "live_refused";
}

let client: Stripe | null = null;

export function stripe(): Stripe {
  const status = stripeStatus();
  if (status !== "ready") {
    if (status === "live_refused") {
      console.error("[boutique] STRIPE_SECRET_KEY n'est pas une clé de TEST : refusée.");
    }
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
  if (process.env.VERCEL_BRANCH_URL) return `https://${process.env.VERCEL_BRANCH_URL}`;
  return new URL(req.url).origin;
}
