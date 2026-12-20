import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { resolveRequestClock } from "@/server/learning/clock";
import { wireDelayedSchedulerHooks } from "@/server/learning/delayed-scheduler";
import { submitTeachTurn } from "@/server/learning/study-service";
import { handleApiError } from "@/server/http/errors";

const TeachSchema = z.object({
  content: z.string().min(1).max(8000),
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
    const body = TeachSchema.parse(await req.json());
    const headerKey = req.headers.get("idempotency-key") ?? undefined;
    wireDelayedSchedulerHooks(db);
    const data = await submitTeachTurn(db, {
      userId: user.id,
      sessionId: id,
      content: body.content,
      idempotencyKey: body.idempotencyKey ?? headerKey,
      aiProvider: getRuntimeAiProvider(),
      clock: resolveRequestClock(req),
    });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
