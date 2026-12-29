/**
 * Transmet les événements Stripe de TEST à la boutique lancée sur cet ordinateur.
 *
 * Stripe ne peut pas joindre « localhost » : ce script lui demande les nouveaux
 * événements toutes les 2 secondes et les remet au webhook, signés avec le
 * secret local. En ligne, il ne sert à rien : Stripe appelle le site directement.
 *
 *   npm run stripe:ecoute            (boutique sur le port 3100)
 *   npm run stripe:ecoute -- 3000    (autre port)
 */
import Stripe from "stripe";

const EVENTS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "charge.refunded",
  "refund.updated",
  "refund.failed",
  "charge.dispute.created",
  "charge.dispute.closed",
];
const EVERY_MS = 2_000;
const CATCH_UP_S = 3_600; // au démarrage, rattrape la dernière heure
const MAX_TRIES = 5;

const { STRIPE_SECRET_KEY: key = "", STRIPE_WEBHOOK_SECRET: secret, STRIPE_MOCK_PORT: mock } = process.env;
const target = `http://localhost:${process.argv[2] ?? 3100}/api/stripe/webhook`;

if (!/^(sk|rk)_test_/.test(key)) {
  console.error(
    key
      ? "STRIPE_SECRET_KEY n'est pas une clé de TEST : refusée."
      : "STRIPE_SECRET_KEY est vide : colle la clé sk_test_ dans .env.local.",
  );
  process.exit(1);
}
if (!secret) {
  console.error("STRIPE_WEBHOOK_SECRET est vide dans .env.local.");
  process.exit(1);
}

const stripe = new Stripe(key, {
  maxNetworkRetries: 2,
  timeout: 15_000,
  ...(mock && { host: "127.0.0.1", port: mock, protocol: "http" }),
});
const since = Math.floor(Date.now() / 1000) - CATCH_UP_S;
const done = new Set();
const tries = new Map();

async function forward(event) {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(target, {
    method: "POST",
    headers: { "Content-Type": "application/json", "stripe-signature": signature },
    body: payload,
    signal: AbortSignal.timeout(40_000),
  });
  return res.status;
}

async function round() {
  const fresh = [];
  for await (const event of stripe.events.list({ types: EVENTS, created: { gte: since }, limit: 100 })) {
    if (!done.has(event.id) && !event.livemode) fresh.push(event);
  }
  for (const event of fresh.reverse()) {
    const status = await forward(event);
    const count = (tries.get(event.id) ?? 0) + 1;
    tries.set(event.id, count);
    if (status === 200 || count >= MAX_TRIES) done.add(event.id);
    console.log(`${new Date().toLocaleTimeString("fr-FR")}  ${event.type}  ${event.id}  → ${status}`);
    if (status !== 200 && count >= MAX_TRIES) console.error(`  abandonné après ${count} essais`);
  }
}

console.log(`Écoute Stripe TEST → ${target}`);
let lastError = "";
for (;;) {
  try {
    await round();
    lastError = "";
  } catch (e) {
    if (e.type === "StripeAuthenticationError" || e.type === "StripePermissionError") {
      console.error(`Clé refusée par Stripe (${e.type}).`);
      process.exit(1);
    }
    const message = e.cause?.code ?? e.message;
    if (message !== lastError) console.error(`En attente : ${message}`);
    lastError = message;
  }
  await new Promise((r) => setTimeout(r, EVERY_MS));
}
