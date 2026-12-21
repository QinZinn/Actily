import fs from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { ActilyDb } from "./client";
import { INITIAL_MIGRATION_SQL } from "./initial-migration-sql";

function splitSqlStatements(sqlContent: string): string[] {
  return sqlContent
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export async function runMigrations(db: ActilyDb): Promise<void> {
  let rawSql = INITIAL_MIGRATION_SQL;
  try {
    const migrationPath = path.join(process.cwd(), "drizzle", "0000_initial.sql");
    rawSql = await fs.readFile(migrationPath, "utf8");
  } catch {
    // Fallback to bundled SQL string in serverless environments where drizzle/ is not traced
    rawSql = INITIAL_MIGRATION_SQL;
  }
  const statements = splitSqlStatements(rawSql);
  for (const statement of statements) {
    await db.execute(sql.raw(statement));
  }
}

async function main() {
  const { getDb } = await import("./client");
  const db = await getDb();
  await runMigrations(db);
  console.log("Actily database migrations applied successfully.");
  process.exit(0);
}

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith(path.join("db", "migrate.ts"))
) {
  main().catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
}
