import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { resolveRequestClock } from "@/server/learning/clock";
import { snoozeDelayedTask } from "@/server/learning/delayed-scheduler";
import { handleApiError } from "@/server/http/errors";

const SnoozeSchema = z.object({
  days: z.number().int().min(1).max(14).default(1),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const body = SnoozeSchema.parse(await req.json());
    const task = await snoozeDelayedTask(
      db,
      user.id,
      id,
      body.days,
      resolveRequestClock(req),
    );
    return NextResponse.json({ task });
  } catch (err) {
    return handleApiError(err);
  }
}
