import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { syncGuestToUser } from "@/server/auth/service";
import { handleApiError } from "@/server/http/errors";

const SyncGuestSchema = z.object({
  guestUserId: z.string().uuid(),
  consentGranted: z.boolean(),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const current = await requireSessionUser(db, req);
    const body = SyncGuestSchema.parse(await req.json());
    const syncSummary = await syncGuestToUser(db, {
      guestUserId: body.guestUserId,
      targetUserId: current.id,
      consentGranted: body.consentGranted,
    });
    return NextResponse.json({ syncSummary });
  } catch (err) {
    return handleApiError(err);
  }
}
