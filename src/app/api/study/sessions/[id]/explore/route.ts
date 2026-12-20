import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { wireRetrievalHook } from "@/server/ingestion/retrieval";
import { resolveRequestClock } from "@/server/learning/clock";
import { submitExploreQuestion } from "@/server/learning/study-service";
import { handleApiError } from "@/server/http/errors";

const ExploreSchema = z.object({
  question: z.string().min(1).max(4000),
  selectedPassageId: z.string().uuid().nullable().optional(),
  idempotencyKey: z.string().max(128).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = ExploreSchema.parse(await req.json());
    const headerKey = req.headers.get("idempotency-key") ?? undefined;
    const aiProvider = getRuntimeAiProvider();
    wireRetrievalHook(db, aiProvider);
    const data = await submitExploreQuestion(db, {
      userId: user.id,
      sessionId: id,
      question: body.question,
      selectedPassageId: body.selectedPassageId,
      idempotencyKey: body.idempotencyKey ?? headerKey,
      aiProvider,
      clock: resolveRequestClock(req),
    });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
