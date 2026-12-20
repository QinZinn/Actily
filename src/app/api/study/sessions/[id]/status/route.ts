import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { updateSessionStatus } from "@/server/learning/study-service";
import { SessionStatusSchema, StudyModeSchema } from "@/lib/types/domain";
import { handleApiError } from "@/server/http/errors";

const StatusSchema = z.object({
  status: SessionStatusSchema,
  activeMode: StudyModeSchema.optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = StatusSchema.parse(await req.json());
    const session = await updateSessionStatus(db, {
      userId: user.id,
      sessionId: id,
      status: body.status,
      activeMode: body.activeMode,
    });
    return NextResponse.json({ session });
  } catch (err) {
    return handleApiError(err);
  }
}
