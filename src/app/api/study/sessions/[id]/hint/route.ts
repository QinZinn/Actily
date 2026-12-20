import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { revealAssistance } from "@/server/learning/study-service";
import { handleApiError } from "@/server/http/errors";

const HintSchema = z.object({
  practiceItemId: z.string().uuid().nullable().optional(),
  revealSolution: z.boolean().optional().default(false),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = HintSchema.parse(await req.json());
    const data = await revealAssistance(db, {
      userId: user.id,
      sessionId: id,
      practiceItemId: body.practiceItemId,
      revealSolution: body.revealSolution,
    });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
