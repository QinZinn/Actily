import { after, NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { getStorageProvider } from "@/server/storage/provider";
import { retrySourceProcessing } from "@/server/library/service";
import { processPendingJobs } from "@/server/ingestion/pipeline";
import { handleApiError } from "@/server/http/errors";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const result = await retrySourceProcessing(db, user.id, id);

    after(async () => {
      try {
        await processPendingJobs(db, getRuntimeAiProvider(), getStorageProvider(), 3);
      } catch (err) {
        console.error("Retry ingestion error:", err);
      }
    });

    return NextResponse.json(result, { status: 202 });
  } catch (err) {
    return handleApiError(err);
  }
}
