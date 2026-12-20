import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getSessionDetails } from "@/server/learning/study-service";
import { handleApiError } from "@/server/http/errors";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const data = await getSessionDetails(db, user.id, id);
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err);
  }
}
