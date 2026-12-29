import { NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/admin";
import { adminActions } from "@/lib/store/admin-actions";
import { StoreError } from "@/lib/store/errors";
import { errorResponse, readJson } from "@/lib/store/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Point d'entrée unique des actions admin : session vérifiée avant tout. */
export async function POST(req: Request, { params }: { params: { action: string } }) {
  if (!isAuthenticated()) {
    return NextResponse.json(
      { ok: false, code: "unauthorized", error: "Session expirée : reconnecte-toi." },
      { status: 401 },
    );
  }
  try {
    if (!Object.hasOwn(adminActions, params.action)) {
      throw new StoreError("unknown_action", "Action inconnue.", 404);
    }
    const result = await adminActions[params.action](await readJson(req));
    return NextResponse.json({ ...result, ok: true });
  } catch (e) {
    return errorResponse(e, `admin ${params.action}`);
  }
}
