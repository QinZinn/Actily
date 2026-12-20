import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import {
  buildSessionCookieHeader,
  getOrCreateSessionUser,
} from "@/server/auth/session";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { createCollectionFromTopic } from "@/server/library/service";
import { handleApiError } from "@/server/http/errors";

const TopicSchema = z.object({
  topic: z.string().min(2).max(200),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const { user, token, createdNewGuest } = await getOrCreateSessionUser(db, req);
    const body = TopicSchema.parse(await req.json());
    const result = await createCollectionFromTopic(
      db,
      user.id,
      body.topic,
      getRuntimeAiProvider(),
    );
    const res = NextResponse.json(result, { status: result.matchedExisting ? 200 : 201 });
    if (createdNewGuest) {
      res.headers.set("Set-Cookie", buildSessionCookieHeader(token));
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
