import { NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/admin";
import { storeEnabled } from "@/lib/store/db";
import { StoreError } from "@/lib/store/errors";
import { errorResponse, readJson } from "@/lib/store/http";
import { checkoutSchema, startCheckout } from "@/lib/store/orders";
import { baseUrl } from "@/lib/store/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Vérifie le panier, enregistre la commande et renvoie l'adresse de paiement Stripe. */
export async function POST(req: Request) {
  try {
    if (!storeEnabled()) throw new StoreError("disabled", "Boutique indisponible.", 404);
    const input = checkoutSchema.parse(await readJson(req));
    const { url, token } = await startCheckout(input, baseUrl(req), isAuthenticated());
    return NextResponse.json({ ok: true, url, token });
  } catch (e) {
    return errorResponse(e, "création de commande");
  }
}
