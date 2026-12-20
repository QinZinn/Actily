import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  createSessionToken,
  readSessionTokenFromRequest,
  verifySessionToken,
} from "@/server/auth/session";
import { registerUser, syncGuestToUser } from "@/server/auth/service";
import { handleApiError } from "@/server/http/errors";

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().max(120).nullable().optional(),
  syncGuestConsent: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const body = RegisterSchema.parse(await req.json());
    const priorToken = await readSessionTokenFromRequest(req);
    const priorPayload = priorToken ? await verifySessionToken(priorToken) : null;

    const user = await registerUser(db, {
      email: body.email,
      password: body.password,
      displayName: body.displayName,
    });

    let syncSummary = null;
    if (priorPayload?.isGuest && body.syncGuestConsent) {
      syncSummary = await syncGuestToUser(db, {
        guestUserId: priorPayload.userId,
        targetUserId: user.id,
        consentGranted: true,
      });
    }

    const token = await createSessionToken({ userId: user.id, isGuest: false });
    const res = NextResponse.json({ user, syncSummary }, { status: 201 });
    res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
