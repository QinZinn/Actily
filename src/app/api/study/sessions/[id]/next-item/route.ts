import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import { studySessions } from "@/server/db/schema";
import { selectNextPracticeItem } from "@/server/learning/selector";
import { handleApiError } from "@/server/http/errors";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const [session] = await db
      .select()
      .from(studySessions)
      .where(eq(studySessions.id, id))
      .limit(1);
    if (!session) throw new NotFoundError("Study session not found");
    assertResourceOwner(user.id, session.userId, false);
    if (session.sessionType === "delayed_check") {
      throw new BadRequestError(
        "Delayed application check sessions are locked to their reserved item.",
        "DELAYED_CHECK_LOCKED",
      );
    }

    const url = new URL(req.url);
    const excludeParam = url.searchParams.get("exclude");
    const excludeItemIds = excludeParam
      ? excludeParam.split(",").map((s) => s.trim()).filter(Boolean)
      : [];

    const selection = await selectNextPracticeItem(db, {
      userId: user.id,
      objectiveId: session.objectiveId,
      sessionId: session.id,
      excludeItemIds,
    });

    if (selection.item) {
      await db
        .update(studySessions)
        .set({ activePracticeItemId: selection.item.id, updatedAt: new Date() })
        .where(eq(studySessions.id, session.id));
    }

    return NextResponse.json(selection);
  } catch (err) {
    return handleApiError(err);
  }
}
