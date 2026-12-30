import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { STORE_MODE, stripe, stripeStatus } from "@/lib/store/stripe";
import { handleStripeEvent } from "@/lib/store/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Réception des événements Stripe. Rien n'est lu avant la vérification de signature. */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || stripeStatus() !== "ready") {
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 });
  }

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(
      await req.text(), // corps brut, indispensable à la signature
      req.headers.get("stripe-signature") ?? "",
      secret,
    );
  } catch {
    return NextResponse.json({ ok: false, error: "bad_signature" }, { status: 400 });
  }
  // Un paiement de test ne valide jamais une vraie commande, ni l'inverse.
  if (event.livemode !== (STORE_MODE === "live")) {
    console.error(`[boutique] événement refusé, boutique en mode ${STORE_MODE}:`, event.id);
    return NextResponse.json({ ok: false, error: "wrong_mode" }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(`[boutique] webhook ${event.type} ${event.id}:`, e);
    return NextResponse.json({ ok: false }, { status: 500 }); // Stripe réessaiera
  }
}
