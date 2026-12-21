import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type ActilyDb = NodePgDatabase<typeof schema>;

export function resolveDatabaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (
    env.DATABASE_URL?.trim() ||
    env.POSTGRES_URL?.trim() ||
    env.POSTGRES_PRISMA_URL?.trim() ||
    env.DATABASE_URL_UNPOOLED?.trim() ||
    ""
  );
}

async function createPgliteDb(dataDir?: string): Promise<{ db: ActilyDb; close: () => Promise<void> }> {
  const [{ PGlite }, { vector }, { drizzle: drizzlePglite }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("@electric-sql/pglite/vector"),
    import("drizzle-orm/pglite"),
  ]);

  const candidate = path.join(
    process.cwd(),
    "node_modules",
    "@electric-sql",
    "pglite",
    "dist",
    "vector.tar.gz",
  );
  const vectorExt = fs.existsSync(candidate)
    ? {
        name: "pgvector",
        setup: async (_pg: unknown, emscriptenOpts: Record<string, unknown>) => ({
          emscriptenOpts,
          bundlePath: pathToFileURL(candidate),
        }),
      }
    : vector;

  const client = new PGlite({
    ...(dataDir && dataDir !== "memory" ? { dataDir } : {}),
    extensions: { vector: vectorExt },
  });
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as ActilyDb;
  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}

type GlobalDbState = {
  dbPromise?: Promise<ActilyDb>;
  initialized?: boolean;
};

const globalForDb = globalThis as unknown as { __actilyDb?: GlobalDbState };

function getGlobalState(): GlobalDbState {
  if (!globalForDb.__actilyDb) {
    globalForDb.__actilyDb = {};
  }
  return globalForDb.__actilyDb;
}

export async function createTestDb(): Promise<{
  db: ActilyDb;
  close: () => Promise<void>;
}> {
  return createPgliteDb("memory");
}

function buildPgPool(databaseUrl: string): Pool {
  const isLocal =
    databaseUrl.includes("localhost") ||
    databaseUrl.includes("127.0.0.1") ||
    databaseUrl.includes("sslmode=disable");
  return new Pool({
    connectionString: databaseUrl,
    max: process.env.VERCEL ? 5 : 10,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  });
}

export async function getDb(): Promise<ActilyDb> {
  const state = getGlobalState();
  if (!state.dbPromise) {
    state.dbPromise = (async () => {
      try {
        const databaseUrl = resolveDatabaseUrl();
        const isRemotePostgres =
          databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://");

        let db: ActilyDb;
        if (isRemotePostgres) {
          const pool = buildPgPool(databaseUrl);
          db = drizzlePg(pool, { schema });
        } else {
          // On Vercel serverless, process.cwd() is read-only; use in-memory PGlite if no Postgres URL is set
          const dataDir =
            databaseUrl && databaseUrl.startsWith("pglite://")
              ? databaseUrl.replace("pglite://", "")
              : process.env.VERCEL
                ? "memory"
                : path.join(process.cwd(), ".actily-pglite");
          const pglite = await createPgliteDb(dataDir);
          db = pglite.db;
        }

        const { runMigrations } = await import("./migrate");
        const { seedStarterUnits } = await import("./seed");

        if (isRemotePostgres) {
          // Use transaction-scoped advisory lock (PgBouncer / Neon / Supabase pooler safe)
          await db.transaction(async (tx) => {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(834719201)`);
            await runMigrations(tx as unknown as ActilyDb);
            await seedStarterUnits(tx as unknown as ActilyDb);
          });
        } else {
          await runMigrations(db);
          await seedStarterUnits(db);
        }

        state.initialized = true;
        return db;
      } catch (err) {
        state.dbPromise = undefined;
        throw err;
      }
    })();
  }
  return state.dbPromise;
}
