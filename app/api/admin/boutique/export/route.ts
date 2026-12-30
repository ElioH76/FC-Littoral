import { NextResponse } from "next/server";

import { isAuthenticated } from "@/lib/admin";
import { audit, db } from "@/lib/store/db";
import { errorResponse } from "@/lib/store/http";
import { detailSheets, supplierCsv, supplierSheets } from "@/lib/store/reports";
import { toCsv, toXlsx } from "@/lib/store/spreadsheet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Téléchargement : ?type=fournisseur|detail & format=xlsx|csv */
export async function GET(req: Request) {
  if (!isAuthenticated()) return new NextResponse("Accès réservé.", { status: 401 });
  try {
    const params = new URL(req.url).searchParams;
    const detail = params.get("type") === "detail";
    const csv = params.get("format") === "csv";
    const base = await db();
    const sheets = detail
      ? await detailSheets(base)
      : csv
        ? [await supplierCsv(base)]
        : await supplierSheets(base);
    await audit(base, "admin", "export", { type: detail ? "detail" : "fournisseur", format: csv ? "csv" : "xlsx" });
    const date = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    const name = `${detail ? "commandes-detail" : "FC-Littoral-order"}-${date}.${csv ? "csv" : "xlsx"}`;
    return new NextResponse(csv ? toCsv(sheets[0]) : Buffer.from(toXlsx(sheets)), {
      headers: {
        "Content-Type": csv
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return errorResponse(e, "export");
  }
}
