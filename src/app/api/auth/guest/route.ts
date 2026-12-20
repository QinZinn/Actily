import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { handleApiError } from "@/server/http/errors";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const res = NextResponse.json({ user, createdNewGuest });
    res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
