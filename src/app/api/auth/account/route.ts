import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import {
  buildClearSessionCookieHeader,
  requireSessionUser,
} from "@/server/auth/session";
import { deleteUserAccount } from "@/server/auth/service";
import { getStorageProvider } from "@/server/storage/provider";
import { handleApiError } from "@/server/http/errors";

export async function DELETE(req: Request) {
  try {
    const db = await getDb();
    const current = await requireSessionUser(db, req);
    const storage = getStorageProvider();
    await deleteUserAccount(db, current.id, (key) => storage.deleteObject(key));
    const res = NextResponse.json({ deleted: true });
    res.headers.set("Set-Cookie", buildClearSessionCookieHeader());
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
