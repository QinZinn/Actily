import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { createFlashcard } from "@/server/learning/fsrs";
import { handleApiError } from "@/server/http/errors";

const CreateCardSchema = z.object({
  objectiveId: z.string().uuid(),
  front: z.string().min(1).max(1000),
  back: z.string().min(1).max(2000),
  sourcePassageId: z.string().uuid().nullable().optional(),
  origin: z.enum(["passage", "misconception", "mistake", "manual"]).optional(),
  status: z.enum(["suggested", "accepted", "dismissed"]).optional(),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const body = CreateCardSchema.parse(await req.json());
    const card = await createFlashcard(db, {
      userId: user.id,
      ...body,
      clock: resolveRequestClock(req),
    });
    return NextResponse.json({ card }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
