import path from "node:path";
import { and, eq } from "drizzle-orm";
import type { ActilyDb } from "./client";
import {
  collections,
  objectives,
  passages,
  practiceItems,
  sourceVersions,
  sources,
} from "./schema";
import { STARTER_UNITS } from "./seed-data";

export async function seedStarterUnits(
  db: ActilyDb,
): Promise<{ collectionIds: string[]; objectiveIds: string[] }> {
  const collectionIds: string[] = [];
  const objectiveIds: string[] = [];

  for (const unit of STARTER_UNITS) {
    const existingCollection = await db
      .select()
      .from(collections)
      .where(
        and(eq(collections.isStarter, true), eq(collections.slug, unit.collectionSlug)),
      )
      .limit(1);

    let collectionId: string;
    if (existingCollection[0]) {
      collectionId = existingCollection[0].id;
    } else {
      const [inserted] = await db
        .insert(collections)
        .values({
          ownerId: null,
          slug: unit.collectionSlug,
          title: unit.collectionTitle,
          description: unit.collectionDescription,
          isStarter: true,
          isAiOverviewOnly: false,
        })
        .returning({ id: collections.id });
      collectionId = inserted.id;
    }
    collectionIds.push(collectionId);

    const existingSource = await db
      .select()
      .from(sources)
      .where(and(eq(sources.collectionId, collectionId), eq(sources.fileName, unit.sourceFileName)))
      .limit(1);

    let sourceId: string;
    let passageIds: string[] = [];
    if (existingSource[0]) {
      sourceId = existingSource[0].id;
      const existingPassages = await db
        .select({ id: passages.id })
        .from(passages)
        .where(eq(passages.sourceId, sourceId));
      passageIds = existingPassages.map((p) => p.id);
    } else {
      const [insertedSource] = await db
        .insert(sources)
        .values({
          collectionId,
          ownerId: null,
          title: unit.sourceTitle,
          fileName: unit.sourceFileName,
          mimeType: "text/plain",
          sizeBytes: unit.passages.reduce((acc, p) => acc + Buffer.byteLength(p.content, "utf8"), 0),
          storageKey: null,
          status: "ready",
          pageCount: Math.max(...unit.passages.map((p) => p.pageNumber)),
          currentVersion: 1,
        })
        .returning({ id: sources.id });
      sourceId = insertedSource.id;

      const [version] = await db
        .insert(sourceVersions)
        .values({
          sourceId,
          versionNumber: 1,
          extractionSummaryJson: { starter: true, pageCount: unit.passages.length },
        })
        .returning({ id: sourceVersions.id });

      for (let i = 0; i < unit.passages.length; i++) {
        const p = unit.passages[i];
        const [insertedPassage] = await db
          .insert(passages)
          .values({
            sourceId,
            sourceVersionId: version.id,
            ownerId: null,
            pageNumber: p.pageNumber,
            sectionTitle: p.sectionTitle,
            sequenceIndex: i,
            content: p.content,
            originalLanguage: "en",
            needsReview: false,
            searchText: `${p.sectionTitle} ${p.content}`.toLowerCase(),
          })
          .returning({ id: passages.id });
        passageIds.push(insertedPassage.id);
      }
    }

    const existingObjective = await db
      .select()
      .from(objectives)
      .where(and(eq(objectives.collectionId, collectionId), eq(objectives.slug, unit.objective.slug)))
      .limit(1);

    let objectiveId: string;
    if (existingObjective[0]) {
      objectiveId = existingObjective[0].id;
    } else {
      const [insertedObj] = await db
        .insert(objectives)
        .values({
          collectionId,
          sourceId,
          ownerId: null,
          slug: unit.objective.slug,
          title: unit.objective.title,
          description: unit.objective.description,
          domain: unit.objective.domain,
          keyIdeasJson: unit.objective.keyIdeas,
          commonErrorsJson: unit.objective.commonErrors,
          rubricJson: unit.objective.rubric,
          rubricVersion: unit.objective.rubricVersion,
          prerequisiteIdsJson: [],
          status: "active",
        })
        .returning({ id: objectives.id });
      objectiveId = insertedObj.id;

      for (const item of unit.items) {
        await db.insert(practiceItems).values({
          objectiveId,
          sourceId,
          passageIdsJson: passageIds,
          prompt: item.prompt,
          itemType: item.itemType,
          expectedReasoning: item.expectedReasoning,
          acceptedAlternativesJson: item.acceptedAlternatives,
          verifierSpecJson: item.verifierSpec,
          hintText: item.hintText,
          validationStatus: "verified",
          isReservedForDelayed: item.isReservedForDelayed,
          isGeneratedExample: false,
        });
      }
    }
    objectiveIds.push(objectiveId);
  }

  return { collectionIds, objectiveIds };
}

async function main() {
  const { getDb } = await import("./client");
  const db = await getDb();
  const result = await seedStarterUnits(db);
  console.log(
    `Seeded ${result.collectionIds.length} starter collections and ${result.objectiveIds.length} objectives.`,
  );
  process.exit(0);
}

if (
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith(path.join("db", "seed.ts"))
) {
  main().catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
}
