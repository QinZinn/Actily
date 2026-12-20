import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { exportUserData } from "@/server/auth/service";
import { handleApiError } from "@/server/http/errors";

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const current = await requireSessionUser(db, req);
    const data = await exportUserData(db, current.id);
    return NextResponse.json(data, {
      headers: {
        "Content-Disposition": `attachment; filename="actily-export-${current.id.slice(0, 8)}.json"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
