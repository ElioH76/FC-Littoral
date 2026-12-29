import { NextResponse } from "next/server";

import { errorResponse } from "@/lib/store/http";
import { getOrderByToken } from "@/lib/store/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Statut de paiement seul, pour la page d'attente (aucune donnée personnelle). */
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  try {
    const order = await getOrderByToken(params.token);
    if (!order) return NextResponse.json({ ok: false }, { status: 404 });
    return NextResponse.json({ ok: true, status: order.paymentStatus });
  } catch (e) {
    return errorResponse(e, "lecture de statut");
  }
}
