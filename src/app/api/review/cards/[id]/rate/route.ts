import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { rateFlashcard } from "@/server/learning/fsrs";
import { FsrsRatingSchema } from "@/lib/types/domain";
import { handleApiError } from "@/server/http/errors";

const RateSchema = z.object({
  rating: FsrsRatingSchema,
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
    const body = RateSchema.parse(await req.json());
    const headerKey = req.headers.get("idempotency-key") ?? undefined;
    const result = await rateFlashcard(db, {
      userId: user.id,
      cardId: id,
      rating: body.rating,
      idempotencyKey: body.idempotencyKey ?? headerKey,
      clock: resolveRequestClock(req),
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
