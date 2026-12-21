import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, resolveDatabaseUrl } from "@/server/db/client";

export async function GET() {
  const dbUrl = resolveDatabaseUrl();
  const dbMode =
    dbUrl.startsWith("postgres://") || dbUrl.startsWith("postgresql://")
      ? "postgres"
      : "pglite";
  const authSecret =
    process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || "";
  const authConfigured = authSecret.length >= 16;
  const openrouterConfigured = Boolean(
    process.env.OPENROUTER_API_KEY?.trim() &&
      (process.env.OPENROUTER_DEFAULT_MODEL?.trim() ||
        (process.env.OPENROUTER_MODEL_MAY?.trim() &&
          process.env.OPENROUTER_MODEL_JEV?.trim() &&
          process.env.OPENROUTER_MODEL_TUTOR?.trim())),
  );

  let dbConnected = false;
  let dbError: string | null = null;
  try {
    const db = await getDb();
    await db.execute(sql`SELECT 1`);
    dbConnected = true;
  } catch (err) {
    dbError = err instanceof Error ? err.message.slice(0, 180) : "Database connection failed";
  }

  const ok = dbConnected && (process.env.NODE_ENV !== "production" || authConfigured);
  return NextResponse.json(
    {
      ok,
      dbMode,
      dbConnected,
      dbError,
      authConfigured,
      openrouterConfigured,
      storageProvider: (process.env.STORAGE_PROVIDER || "local").trim().toLowerCase(),
    },
    { status: ok ? 200 : 503 },
  );
}
