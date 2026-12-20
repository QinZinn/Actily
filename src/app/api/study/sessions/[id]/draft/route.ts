import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { saveSessionDraft } from "@/server/learning/study-service";
import { StudyModeSchema } from "@/lib/types/domain";
import { handleApiError } from "@/server/http/errors";

const DraftSchema = z.object({
  draftText: z.string().max(10_000),
  activeMode: StudyModeSchema.optional(),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = DraftSchema.parse(await req.json());
    const session = await saveSessionDraft(db, {
      userId: user.id,
      sessionId: id,
      draftText: body.draftText,
      activeMode: body.activeMode,
    });
    return NextResponse.json({ session });
  } catch (err) {
    return handleApiError(err);
  }
}
