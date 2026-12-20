import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import * as schema from "./schema";

export type ActilyDb = NodePgDatabase<typeof schema>;

function resolvePgliteVectorExtension() {
  const candidate = path.join(
    process.cwd(),
    "node_modules",
    "@electric-sql",
    "pglite",
    "dist",
    "vector.tar.gz",
  );
  if (fs.existsSync(candidate)) {
    return {
      name: "pgvector",
      setup: async (_pg: unknown, emscriptenOpts: Record<string, unknown>) => ({
        emscriptenOpts,
        bundlePath: pathToFileURL(candidate),
      }),
    };
  }
  return vector;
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
  const client = new PGlite({ extensions: { vector: resolvePgliteVectorExtension() } });
  await client.waitReady;
  const db = drizzlePglite(client, { schema }) as unknown as ActilyDb;
  return {
    db,
    close: async () => {
      await client.close();
    },
  };
}

export async function getDb(): Promise<ActilyDb> {
  const state = getGlobalState();
  if (!state.dbPromise) {
    state.dbPromise = (async () => {
      try {
        const databaseUrl = process.env.DATABASE_URL?.trim();
        let db: ActilyDb;
        if (
          databaseUrl &&
          (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://"))
        ) {
          const pool = new Pool({ connectionString: databaseUrl });
          db = drizzlePg(pool, { schema });
        } else {
          const dataDir =
            databaseUrl && databaseUrl.startsWith("pglite://")
              ? databaseUrl.replace("pglite://", "")
              : path.join(process.cwd(), ".actily-pglite");
          const client = new PGlite({
            ...(dataDir === "memory" ? {} : { dataDir }),
            extensions: { vector: resolvePgliteVectorExtension() },
          });
          await client.waitReady;
          db = drizzlePglite(client, { schema }) as unknown as ActilyDb;
        }

        const { runMigrations } = await import("./migrate");
        const { seedStarterUnits } = await import("./seed");
        const isRemotePostgres = Boolean(
          databaseUrl &&
            (databaseUrl.startsWith("postgres://") ||
              databaseUrl.startsWith("postgresql://")),
        );
        if (isRemotePostgres) {
          await db.execute(sql`SELECT pg_advisory_lock(834719201)`);
          try {
            await runMigrations(db);
            await seedStarterUnits(db);
          } finally {
            await db.execute(sql`SELECT pg_advisory_unlock(834719201)`);
          }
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
