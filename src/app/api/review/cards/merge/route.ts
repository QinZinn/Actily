import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { mergeFlashcards } from "@/server/learning/fsrs";
import { handleApiError } from "@/server/http/errors";

const MergeSchema = z.object({
  sourceCardId: z.string().uuid(),
  targetCardId: z.string().uuid(),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const body = MergeSchema.parse(await req.json());
    const card = await mergeFlashcards(
      db,
      user.id,
      body.sourceCardId,
      body.targetCardId,
    );
    return NextResponse.json({ card });
  } catch (err) {
    return handleApiError(err);
  }
}
