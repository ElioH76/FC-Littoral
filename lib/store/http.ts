import "server-only";

import { NextResponse } from "next/server";
import { ZodError } from "zod";

import { StoreError } from "@/lib/store/errors";

/** Traduit une erreur en réponse JSON : message clair, sans détail technique. */
export function errorResponse(e: unknown, context: string): NextResponse {
  if (e instanceof StoreError) {
    return NextResponse.json({ ok: false, code: e.code, error: e.message }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { ok: false, code: "invalid", error: e.issues[0]?.message ?? "Données invalides." },
      { status: 422 },
    );
  }
  console.error(`[boutique] ${context}:`, e);
  return NextResponse.json(
    { ok: false, code: "server_error", error: "Une erreur est survenue. Réessayez dans un instant." },
    { status: 500 },
  );
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new StoreError("invalid_json", "Requête illisible.", 400);
  }
}
