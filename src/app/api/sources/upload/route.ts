import { after, NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { BadRequestError } from "@/server/auth/guards";
import { getRuntimeAiProvider } from "@/server/ai/factory";
import { getStorageProvider } from "@/server/storage/provider";
import { enqueueSourceIngestion, processPendingJobs } from "@/server/ingestion/pipeline";
import { handleApiError } from "@/server/http/errors";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const formData = await req.formData();

    const collectionId = String(formData.get("collectionId") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const file = formData.get("file");

    if (!collectionId) {
      throw new BadRequestError("collectionId is required.");
    }
    if (!(file instanceof File)) {
      throw new BadRequestError("A file upload is required.");
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const storage = getStorageProvider();
    const { source, job } = await enqueueSourceIngestion(db, storage, {
      userId: user.id,
      collectionId,
      title: title || file.name,
      fileName: file.name,
      mimeType: file.type || "text/plain",
      buffer,
    });

    // Process asynchronously after returning 202 Accepted so Vercel serverless executes ingestion reliably
    after(async () => {
      try {
        await processPendingJobs(db, getRuntimeAiProvider(), storage, 3);
      } catch (err) {
        console.error("Async ingestion error:", err);
      }
    });

    return NextResponse.json({ source, job }, { status: 202 });
  } catch (err) {
    return handleApiError(err);
  }
}
