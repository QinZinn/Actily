import { NextResponse } from "next/server";
import { buildClearSessionCookieHeader } from "@/server/auth/session";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.headers.set("Set-Cookie", buildClearSessionCookieHeader());
  return res;
}
