import { NextResponse } from "next/server";

import { ADMIN_COOKIE, checkPassword, sessionToken } from "@/lib/admin";
import { allowAttempt, forgetAttempts } from "@/lib/login-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let password = "";
  try {
    const body = (await req.json()) as { password?: string };
    password = typeof body?.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  if (!(await allowAttempt(req))) {
    return NextResponse.json({ ok: false, error: "too_many" }, { status: 429 });
  }
  if (!checkPassword(password)) {
    return NextResponse.json({ ok: false, error: "bad_password" }, { status: 401 });
  }

  await forgetAttempts(req);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, sessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8, // 8 h
  });
  return res;
}
