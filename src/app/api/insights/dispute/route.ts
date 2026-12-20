import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { disputeEvidenceEvent } from "@/server/learning/insights-service";
import { handleApiError } from "@/server/http/errors";

const DisputeSchema = z.object({
  eventId: z.string().uuid(),
  note: z.string().min(3).max(1000),
});

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const body = DisputeSchema.parse(await req.json());
    const result = await disputeEvidenceEvent(db, {
      userId: user.id,
      eventId: body.eventId,
      note: body.note,
    });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
