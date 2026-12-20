import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { getTodayRecommendation } from "@/server/learning/study-service";
import { resolveRequestClock } from "@/server/learning/clock";
import { handleApiError } from "@/server/http/errors";

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const clock = resolveRequestClock(req);
    const data = await getTodayRecommendation(db, user.id, clock);
    const res = NextResponse.json({ user, ...data });
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
