import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { startOrResumeStudySession } from "@/server/learning/study-service";
import { StudyModeSchema } from "@/lib/types/domain";
import { handleApiError } from "@/server/http/errors";

const StartSessionSchema = z.object({
  objectiveId: z.string().min(1),
  mode: StudyModeSchema.optional(),
  forceNew: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const body = StartSessionSchema.parse(await req.json());
    const data = await startOrResumeStudySession(db, {
      userId: user.id,
      objectiveId: body.objectiveId,
      mode: body.mode,
      forceNew: body.forceNew,
    });
    const res = NextResponse.json(data);
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
