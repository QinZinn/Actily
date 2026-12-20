import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { confirmPassageReview } from "@/server/library/service";
import { handleApiError } from "@/server/http/errors";

const ConfirmSchema = z.object({
  passageId: z.string().uuid(),
  correctedContent: z.string().max(10_000).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = ConfirmSchema.parse(await req.json());
    const result = await confirmPassageReview(db, {
      userId: user.id,
      sourceId: id,
      passageId: body.passageId,
      correctedContent: body.correctedContent,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
