import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getStorageProvider } from "@/server/storage/provider";
import {
  deleteSourceCompletely,
  getAuthorizedSourceWithPassages,
} from "@/server/library/service";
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
    return NextResponse.json(data);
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
    await deleteSourceCompletely(db, getStorageProvider(), user.id, id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
