import { NextResponse } from "next/server";

import { storeEnabled } from "@/lib/store/db";
import { StoreError } from "@/lib/store/errors";
import { errorResponse, readJson } from "@/lib/store/http";
import { declareWithdrawal, withdrawalSchema } from "@/lib/store/withdrawal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Enregistre une rétractation et envoie l'accusé de réception. */
export async function POST(req: Request) {
  try {
    if (!storeEnabled()) throw new StoreError("disabled", "Boutique indisponible.", 404);
    const input = withdrawalSchema.parse(await readJson(req));
    return NextResponse.json({ ok: true, ...(await declareWithdrawal(input)) });
  } catch (e) {
    return errorResponse(e, "rétractation");
  }
}
