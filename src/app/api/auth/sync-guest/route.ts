import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  GUEST_BACKUP_COOKIE_NAME,
  requireSessionUser,
  verifySessionToken,
} from "@/server/auth/session";
import { syncGuestToUser } from "@/server/auth/service";
import { BadRequestError, ForbiddenError } from "@/server/auth/guards";
import { handleApiError } from "@/server/http/errors";

const SyncGuestSchema = z.object({
  consentGranted: z.boolean(),
});

function readSignedGuestCookie(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === GUEST_BACKUP_COOKIE_NAME) return decodeURIComponent(v);
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const current = await requireSessionUser(db, req);
    if (current.isGuest) {
      throw new ForbiddenError("Sign in to a full account before syncing guest progress.");
    }
    const body = SyncGuestSchema.parse(await req.json());
    const guestToken = readSignedGuestCookie(req);
    if (!guestToken) {
      throw new BadRequestError(
        "No verified guest session cookie found to sync.",
        "NO_GUEST_SESSION",
      );
    }
    const verified = await verifySessionToken(guestToken);
    if (!verified || !verified.isGuest) {
      throw new ForbiddenError("Invalid guest session token.");
    }
    const syncSummary = await syncGuestToUser(db, {
      guestUserId: verified.userId,
      targetUserId: current.id,
      consentGranted: body.consentGranted,
    });
    return NextResponse.json({ syncSummary });
  } catch (err) {
    return handleApiError(err);
  }
}
