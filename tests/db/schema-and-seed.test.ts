import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createTestDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedStarterUnits } from "@/server/db/seed";
import { collections, objectives, passages, practiceItems } from "@/server/db/schema";
import { eq } from "drizzle-orm";

describe("Task 1: PostgreSQL/pgvector schema, migrations, and starter units seed", () => {
  it("runs migrations on PGlite with pgvector and creates all 17 core tables", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);

      const res = await db.execute(sql`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
        ORDER BY table_name
      `);
      const tableNames = res.rows.map((r) => String((r as { table_name: string }).table_name));

      const expectedTables = [
        "background_jobs",
        "card_reviews",
        "collections",
        "delayed_tasks",
        "evidence_events",
        "flashcards",
        "item_exposures",
        "jev_decisions",
        "objective_evidence",
        "objectives",
        "passages",
        "practice_items",
        "session_turns",
        "source_versions",
        "sources",
        "study_sessions",
        "users",
      ];

      for (const table of expectedTables) {
        expect(tableNames).toContain(table);
      }

      const extRes = await db.execute(sql`
        SELECT extname FROM pg_extension WHERE extname = 'vector'
      `);
      expect(extRes.rows.length).toBe(1);
    } finally {
      await close();
    }
  });

  it("seeds Comparing fractions and Correlation vs. causation idempotently with verified & reserved delayed items", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);

      const first = await seedStarterUnits(db);
      const second = await seedStarterUnits(db);

      expect(first.collectionIds).toHaveLength(2);
      expect(second.collectionIds).toEqual(first.collectionIds);
      expect(first.objectiveIds).toHaveLength(2);
      expect(second.objectiveIds).toEqual(first.objectiveIds);

      const starterCollections = await db
        .select()
        .from(collections)
        .where(eq(collections.isStarter, true));
      expect(starterCollections).toHaveLength(2);

      const allObjectives = await db.select().from(objectives);
      const fractionsObj = allObjectives.find((o) => o.slug === "compare-fractions");
      const correlationObj = allObjectives.find((o) => o.slug === "correlation-vs-causation");

      expect(fractionsObj).toBeDefined();
      expect(correlationObj).toBeDefined();
      expect(fractionsObj?.domain).toBe("math_fractions");
      expect(correlationObj?.domain).toBe("conceptual");
      expect(fractionsObj?.rubricVersion).toBeTruthy();
      expect(correlationObj?.rubricVersion).toBeTruthy();

      for (const obj of [fractionsObj!, correlationObj!]) {
        const objPassages = await db
          .select()
          .from(passages)
          .where(eq(passages.sourceId, obj.sourceId!));
        expect(objPassages.length).toBeGreaterThanOrEqual(2);

        const items = await db
          .select()
          .from(practiceItems)
          .where(eq(practiceItems.objectiveId, obj.id));

        expect(items.length).toBeGreaterThanOrEqual(5);
        expect(items.every((item) => item.validationStatus === "verified")).toBe(true);

        const delayedReserved = items.filter((item) => item.isReservedForDelayed);
        expect(delayedReserved.length).toBeGreaterThanOrEqual(2);

        const normalItems = items.filter((item) => !item.isReservedForDelayed);
        expect(normalItems.some((item) => item.itemType === "teach_seed")).toBe(true);
        expect(normalItems.some((item) => item.itemType === "transfer")).toBe(true);
      }
    } finally {
      await close();
    }
  });
});
