import crypto from "node:crypto";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  backgroundJobs,
  collections,
  objectives,
  passages,
  practiceItems,
  sources,
} from "@/server/db/schema";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import type { AiProvider } from "@/server/ai/provider";
import type { StorageProvider } from "@/server/storage/provider";
import type { ObjectiveRubric } from "@/lib/types/domain";

export async function listLibraryForUser(db: ActilyDb, userId: string) {
  const userCollections = await db
    .select()
    .from(collections)
    .where(or(eq(collections.isStarter, true), eq(collections.ownerId, userId)))
    .orderBy(desc(collections.isStarter), desc(collections.createdAt));

  const userSources = await db
    .select()
    .from(sources)
    .where(or(isNull(sources.ownerId), eq(sources.ownerId, userId)))
    .orderBy(desc(sources.createdAt));

  const userObjectives = await db
    .select()
    .from(objectives)
    .where(or(isNull(objectives.ownerId), eq(objectives.ownerId, userId)))
    .orderBy(asc(objectives.createdAt));

  return {
    collections: userCollections.map((col) => ({
      ...col,
      sources: userSources.filter((s) => s.collectionId === col.id),
      objectives: userObjectives.filter((o) => o.collectionId === col.id),
    })),
  };
}

export async function createPrivateCollection(
  db: ActilyDb,
  userId: string,
  input: { title: string; description?: string },
) {
  const title = input.title.trim();
  if (!title) throw new BadRequestError("Collection title is required.");

  const [created] = await db
    .insert(collections)
    .values({
      ownerId: userId,
      title,
      description: input.description?.trim() ?? "",
      isStarter: false,
      isAiOverviewOnly: false,
    })
    .returning();
  return created;
}

export async function getAuthorizedSourceWithPassages(
  db: ActilyDb,
  userId: string,
  sourceId: string,
) {
  const [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.id, sourceId))
    .limit(1);
  if (!source) throw new NotFoundError("Source not found");
  assertResourceOwner(userId, source.ownerId, true);

  const sourcePassages = await db
    .select()
    .from(passages)
    .where(eq(passages.sourceId, source.id))
    .orderBy(asc(passages.sequenceIndex));

  const sourceObjectives = await db
    .select()
    .from(objectives)
    .where(eq(objectives.sourceId, source.id))
    .orderBy(asc(objectives.createdAt));

  return {
    source,
    passages: sourcePassages,
    objectives: sourceObjectives,
  };
}

export async function confirmPassageReview(
  db: ActilyDb,
  params: {
    userId: string;
    sourceId: string;
    passageId: string;
    correctedContent?: string;
  },
) {
  const [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.id, params.sourceId))
    .limit(1);
  if (!source) throw new NotFoundError("Source not found");
  assertResourceOwner(params.userId, source.ownerId, false);

  const [passage] = await db
    .select()
    .from(passages)
    .where(and(eq(passages.id, params.passageId), eq(passages.sourceId, source.id)))
    .limit(1);
  if (!passage) throw new NotFoundError("Passage not found");

  const nextContent = params.correctedContent?.trim() || passage.content;
  const [updatedPassage] = await db
    .update(passages)
    .set({
      content: nextContent,
      searchText: `${passage.sectionTitle ?? ""} ${nextContent}`.toLowerCase(),
      needsReview: false,
      reviewReason: null,
    })
    .where(eq(passages.id, passage.id))
    .returning();

  const remainingNeedsReview = await db
    .select({ id: passages.id })
    .from(passages)
    .where(and(eq(passages.sourceId, source.id), eq(passages.needsReview, true)));

  if (remainingNeedsReview.length === 0 && source.status === "needs_review") {
    await db
      .update(sources)
      .set({ status: "ready", updatedAt: new Date() })
      .where(eq(sources.id, source.id));
  }

  return {
    passage: updatedPassage,
    sourceReady: remainingNeedsReview.length === 0,
  };
}

export async function retrySourceProcessing(
  db: ActilyDb,
  userId: string,
  sourceId: string,
) {
  const [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.id, sourceId))
    .limit(1);
  if (!source) throw new NotFoundError("Source not found");
  assertResourceOwner(userId, source.ownerId, false);

  await db
    .update(sources)
    .set({
      status: "queued",
      errorMessage: null,
      currentVersion: source.currentVersion + 1,
      updatedAt: new Date(),
    })
    .where(eq(sources.id, source.id));

  const [job] = await db
    .insert(backgroundJobs)
    .values({
      userId,
      type: "ingest_source",
      payloadJson: { sourceId: source.id },
      status: "queued",
    })
    .returning();

  return { sourceId: source.id, job };
}

export async function updateObjectiveMetadata(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    title?: string;
    description?: string;
    keyIdeas?: string[];
    commonErrors?: string[];
  },
) {
  const [obj] = await db
    .select()
    .from(objectives)
    .where(eq(objectives.id, params.objectiveId))
    .limit(1);
  if (!obj) throw new NotFoundError("Objective not found");
  assertResourceOwner(params.userId, obj.ownerId, false);

  const [updated] = await db
    .update(objectives)
    .set({
      ...(params.title !== undefined ? { title: params.title.trim() } : {}),
      ...(params.description !== undefined ? { description: params.description.trim() } : {}),
      ...(params.keyIdeas !== undefined ? { keyIdeasJson: params.keyIdeas } : {}),
      ...(params.commonErrors !== undefined ? { commonErrorsJson: params.commonErrors } : {}),
      updatedAt: new Date(),
    })
    .where(eq(objectives.id, obj.id))
    .returning();
  return updated;
}

export async function deleteSourceCompletely(
  db: ActilyDb,
  storage: StorageProvider,
  userId: string,
  sourceId: string,
): Promise<void> {
  const [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.id, sourceId))
    .limit(1);
  if (!source) throw new NotFoundError("Source not found");
  assertResourceOwner(userId, source.ownerId, false);

  if (source.storageKey) {
    await storage.deleteObject(source.storageKey).catch(() => {});
  }

  // Delete unverified items derived from this source and cascade-delete source + versions + passages
  await db
    .delete(practiceItems)
    .where(
      and(
        eq(practiceItems.sourceId, source.id),
        eq(practiceItems.validationStatus, "unverified"),
      ),
    );
  await db.delete(sources).where(eq(sources.id, source.id));
}

export async function createCollectionFromTopic(
  db: ActilyDb,
  userId: string,
  topicInput: string,
  aiProvider: AiProvider,
) {
  const topic = topicInput.trim();
  if (!topic) throw new BadRequestError("Please enter a topic to learn.");

  // Check if topic matches an existing starter unit or user objective first
  const accessibleObjectives = await db
    .select()
    .from(objectives)
    .where(or(isNull(objectives.ownerId), eq(objectives.ownerId, userId)));

  const lowerTopic = topic.toLowerCase();
  const matchedObj = accessibleObjectives.find(
    (o) =>
      o.title.toLowerCase().includes(lowerTopic) ||
      lowerTopic.includes(o.title.toLowerCase()) ||
      o.slug.replace(/-/g, " ").includes(lowerTopic),
  );

  if (matchedObj) {
    const [matchedCol] = await db
      .select()
      .from(collections)
      .where(eq(collections.id, matchedObj.collectionId))
      .limit(1);
    return {
      matchedExisting: true,
      collection: matchedCol,
      objective: matchedObj,
    };
  }

  // Otherwise propose a private AI-overview collection + editable starter objective via OpenRouter
  const proposal = await aiProvider.completeJson<{
    objectives?: Array<{
      title?: string;
      description?: string;
      domain?: "math_fractions" | "conceptual" | "general";
      keyIdeas?: string[];
      commonErrors?: string[];
      rubric?: ObjectiveRubric;
      items?: Array<{
        prompt: string;
        itemType?: "teach_seed" | "practice" | "transfer" | "delayed_check";
        expectedReasoning: string;
        acceptedAlternatives?: string[];
        hintText?: string;
        isReservedForDelayed?: boolean;
      }>;
    }>;
  }>({
    role: "ingest",
    messages: [
      {
        role: "system",
        content:
          "Create a starter active-learning objective, rubric, key ideas, common errors, and 4 practice items (including 2 delayed_check items with isReservedForDelayed: true) for the learner's requested topic. Return valid JSON matching { objectives: [...] }.",
      },
      {
        role: "user",
        content: `Learner wants to learn: "${topic}"`,
      },
    ],
  });

  const proposed = proposal.data.objectives?.[0];
  const [collection] = await db
    .insert(collections)
    .values({
      ownerId: userId,
      title: topic,
      description:
        proposed?.description ||
        `Private study collection for ${topic}. Add your own PDF, DOCX, or TXT notes anytime for cited tutoring.`,
      isStarter: false,
      isAiOverviewOnly: true,
    })
    .returning();

  const slug = `${topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)}-${crypto.randomBytes(2).toString("hex")}`;

  const rubric: ObjectiveRubric = proposed?.rubric ?? {
    version: "topic-v1",
    coreClaim: `Explain ${topic} in your own words and apply it accurately to an unseen case.`,
    requiredConcepts: [topic],
    acceptedAlternatives: ["Equivalent own-words explanation"],
    commonMisconceptions: [],
    transferCriteria: `Apply ${topic} to a new unfamiliar scenario.`,
  };

  const [objective] = await db
    .insert(objectives)
    .values({
      collectionId: collection.id,
      ownerId: userId,
      slug,
      title: proposed?.title || topic,
      description:
        proposed?.description ||
        `Build an explanation of ${topic} in your own words and test it on contrasting cases.`,
      domain: proposed?.domain ?? "conceptual",
      keyIdeasJson: proposed?.keyIdeas ?? [],
      commonErrorsJson: proposed?.commonErrors ?? [],
      rubricJson: rubric,
      rubricVersion: rubric.version || "topic-v1",
      status: "active",
    })
    .returning();

  const itemsToInsert =
    proposed?.items && proposed.items.length > 0
      ? proposed.items
      : [
          {
            prompt: `How would you explain ${topic} to someone seeing it for the first time?`,
            itemType: "teach_seed" as const,
            expectedReasoning: rubric.coreClaim,
            acceptedAlternatives: rubric.acceptedAlternatives,
            isReservedForDelayed: false,
          },
          {
            prompt: `Apply ${topic} to a brand-new example and justify why your reasoning holds.`,
            itemType: "transfer" as const,
            expectedReasoning: rubric.transferCriteria,
            acceptedAlternatives: rubric.acceptedAlternatives,
            isReservedForDelayed: false,
          },
          {
            prompt: `Seven-day check: Independently apply ${topic} to a contrasting case without notes.`,
            itemType: "delayed_check" as const,
            expectedReasoning: rubric.coreClaim,
            acceptedAlternatives: rubric.acceptedAlternatives,
            isReservedForDelayed: true,
          },
          {
            prompt: `Follow-up check: Spot where a naive shortcut for ${topic} breaks down.`,
            itemType: "delayed_check" as const,
            expectedReasoning: rubric.coreClaim,
            acceptedAlternatives: rubric.acceptedAlternatives,
            isReservedForDelayed: true,
          },
        ];

  for (const item of itemsToInsert) {
    await db.insert(practiceItems).values({
      objectiveId: objective.id,
      prompt: item.prompt,
      itemType: item.isReservedForDelayed ? "delayed_check" : item.itemType ?? "practice",
      expectedReasoning: item.expectedReasoning,
      acceptedAlternativesJson: item.acceptedAlternatives ?? [],
      hintText: item.hintText ?? null,
      validationStatus: "verified",
      isReservedForDelayed: Boolean(item.isReservedForDelayed),
      isGeneratedExample: true,
    });
  }

  return {
    matchedExisting: false,
    collection,
    objective,
  };
}
