import path from "node:path";
import { Pool } from "pg";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import * as schema from "./schema";

export type ActilyDb = NodePgDatabase<typeof schema>;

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
  const client = new PGlite({ extensions: { vector } });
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
        const client = new PGlite(dataDir === "memory" ? undefined : dataDir, {
          extensions: { vector },
        });
        await client.waitReady;
        db = drizzlePglite(client, { schema }) as unknown as ActilyDb;
      }

      const { runMigrations } = await import("./migrate");
      const { seedStarterUnits } = await import("./seed");
      await runMigrations(db);
      await seedStarterUnits(db);
      state.initialized = true;
      return db;
    })();
  }
  return state.dbPromise;
}
