import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { getReviewQueue } from "@/server/learning/delayed-scheduler";
import { handleApiError } from "@/server/http/errors";

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const queue = await getReviewQueue(db, user.id, resolveRequestClock(req));
    const res = NextResponse.json({ user, ...queue });
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
