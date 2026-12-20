import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import { requireSessionUser } from "@/server/auth/session";
import { assertResourceOwner, NotFoundError } from "@/server/auth/guards";
import { collections, sources } from "@/server/db/schema";
import { getStorageProvider } from "@/server/storage/provider";
import { handleApiError } from "@/server/http/errors";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const db = await getDb();
    const user = await requireSessionUser(db, req);
    const { id } = await context.params;
    const [col] = await db.select().from(collections).where(eq(collections.id, id)).limit(1);
    if (!col) throw new NotFoundError("Collection not found");
    assertResourceOwner(user.id, col.ownerId, false);

    const storage = getStorageProvider();
    const colSources = await db.select().from(sources).where(eq(sources.collectionId, col.id));
    for (const s of colSources) {
      if (s.storageKey) {
        await storage.deleteObject(s.storageKey).catch(() => {});
      }
    }

    await db.delete(collections).where(eq(collections.id, col.id));
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
