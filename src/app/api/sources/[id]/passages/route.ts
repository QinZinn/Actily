import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getAuthorizedSourceWithPassages } from "@/server/library/service";
import { handleApiError } from "@/server/http/errors";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const data = await getAuthorizedSourceWithPassages(db, user.id, id);
    return NextResponse.json({ passages: data.passages, source: data.source });
  } catch (err) {
    return handleApiError(err);
  }
}
