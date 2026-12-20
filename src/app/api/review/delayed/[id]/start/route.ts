import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { startDelayedCheckSession } from "@/server/learning/delayed-scheduler";
import { handleApiError } from "@/server/http/errors";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const sessionData = await startDelayedCheckSession(
      db,
      user.id,
      id,
      resolveRequestClock(req),
    );
    return NextResponse.json(sessionData);
  } catch (err) {
    return handleApiError(err);
  }
}
