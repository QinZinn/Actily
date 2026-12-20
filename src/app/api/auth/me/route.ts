import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
  requireSessionUser,
} from "@/server/auth/session";
import { updateUserPreferences } from "@/server/auth/service";
import { handleApiError } from "@/server/http/errors";

const PatchPreferencesSchema = z.object({
  displayName: z.string().max(120).nullable().optional(),
  interfaceLanguage: z.string().min(2).max(16).optional(),
  studyLanguage: z.string().min(2).max(16).optional(),
  grade: z.string().max(80).nullable().optional(),
  country: z.string().max(80).nullable().optional(),
  schoolAffiliation: z.string().max(160).nullable().optional(),
  reminderOptIn: z.boolean().optional(),
});

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const res = NextResponse.json({ user });
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const db = await getDb();
    const current = await requireSessionUser(db, req);
    const body = PatchPreferencesSchema.parse(await req.json());
    const user = await updateUserPreferences(db, current.id, body);
    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
