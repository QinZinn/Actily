import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { getInsightsDashboard } from "@/server/learning/insights-service";
import { handleApiError } from "@/server/http/errors";

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const data = await getInsightsDashboard(db, user.id);
    const res = NextResponse.json({ user, ...data });
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
