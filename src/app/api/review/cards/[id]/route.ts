import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { deleteFlashcard, updateFlashcard } from "@/server/learning/fsrs";
import { handleApiError } from "@/server/http/errors";

const UpdateCardSchema = z.object({
  front: z.string().min(1).max(1000).optional(),
  back: z.string().min(1).max(2000).optional(),
  status: z.enum(["suggested", "accepted", "dismissed"]).optional(),
  snoozeDays: z.number().int().min(1).max(30).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = UpdateCardSchema.parse(await req.json());
    const card = await updateFlashcard(db, {
      userId: user.id,
      cardId: id,
      ...body,
      clock: resolveRequestClock(req),
    });
    return NextResponse.json({ card });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    await deleteFlashcard(db, user.id, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
