import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { getStorageProvider } from "@/server/storage/provider";
import { processPendingJobs } from "@/server/ingestion/pipeline";
import { requireSessionUser } from "@/server/auth/session";
import { UnauthorizedError } from "@/server/auth/guards";
import { handleApiError } from "@/server/http/errors";

async function authorizeCronOrUser(req: Request, db: Awaited<ReturnType<typeof getDb>>) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization");
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return;
  }
  try {
    await requireSessionUser(db, req);
  } catch {
    throw new UnauthorizedError("Unauthorized job trigger.");
  }
}

export async function GET(req: Request) {
  try {
    const db = await getDb();
    await authorizeCronOrUser(req, db);
    const processed = await processPendingJobs(
      db,
      getRuntimeAiProvider(),
      getStorageProvider(),
      5,
    );
    return NextResponse.json({ processed });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  return GET(req);
}
