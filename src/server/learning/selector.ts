import { and, asc, eq } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  itemExposures,
  objectiveEvidence,
  practiceItems,
} from "@/server/db/schema";
import { enqueueItemGeneration } from "@/server/ingestion/pipeline";

export const MAX_QUICK_PRACTICE_QUESTIONS = 5;

export interface SelectedPracticeResult {
  item: typeof practiceItems.$inferSelect | null;
  reason: string;
  shouldStopEarly: boolean;
  exhausted: boolean;
  isLabeledFallbackPractice: boolean;
  queuedJobId: string | null;
}

export async function selectNextPracticeItem(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    sessionId: string;
    excludeItemIds?: string[];
  },
): Promise<SelectedPracticeResult> {
  const [ev] = await db
    .select()
    .from(objectiveEvidence)
    .where(
      and(
        eq(objectiveEvidence.userId, params.userId),
        eq(objectiveEvidence.objectiveId, params.objectiveId),
      ),
    )
    .limit(1);

  const sessionExposures = await db
    .select()
    .from(itemExposures)
    .where(
      and(
        eq(itemExposures.userId, params.userId),
        eq(itemExposures.sessionId, params.sessionId),
      ),
    );

  const allUserExposures = await db
    .select()
    .from(itemExposures)
    .where(eq(itemExposures.userId, params.userId));

  const hasSufficientEvidence =
    ev?.explanationState === "independent" &&
    ev?.transferState === "independent" &&
    (!ev.confirmedMisconception || ev.misconceptionRetested);

  const shouldStopEarly =
    hasSufficientEvidence || sessionExposures.length >= MAX_QUICK_PRACTICE_QUESTIONS;

  const exposedSolutionIds = new Set(
    allUserExposures.filter((e) => e.solutionRevealed).map((e) => e.practiceItemId),
  );
  const seenInSessionIds = new Set([
    ...sessionExposures.map((e) => e.practiceItemId),
    ...(params.excludeItemIds ?? []),
  ]);
  const everSeenIds = new Set(allUserExposures.map((e) => e.practiceItemId));

  const allItems = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.objectiveId, params.objectiveId))
    .orderBy(asc(practiceItems.createdAt));

  // STRICT EXCLUSION: never select reserved delayed items, exposed solutions, or unverified items for independent assessment
  const eligibleVerified = allItems.filter(
    (item) =>
      !item.isReservedForDelayed &&
      item.validationStatus === "verified" &&
      !exposedSolutionIds.has(item.id) &&
      !seenInSessionIds.has(item.id),
  );

  // Priority 1: Confirmed misconception that has not been retested yet
  if (ev?.confirmedMisconception && !ev.misconceptionRetested) {
    const misconceptionItem =
      eligibleVerified.find(
        (i) => Boolean((i.verifierSpecJson as Record<string, unknown>)?.testsMisconception),
      ) ??
      eligibleVerified.find((i) => i.itemType === "practice" || i.itemType === "transfer");
    if (misconceptionItem) {
      return {
        item: misconceptionItem,
        reason: `Prioritized to retest confirmed misconception: ${ev.confirmedMisconception}`,
        shouldStopEarly: false,
        exhausted: false,
        isLabeledFallbackPractice: false,
        queuedJobId: null,
      };
    }
  }

  // Priority 2: Unseen transfer application
  const unseenTransfer = eligibleVerified.find(
    (i) => i.itemType === "transfer" && !everSeenIds.has(i.id),
  );
  if (unseenTransfer) {
    return {
      item: unseenTransfer,
      reason: "Selected an unseen transfer problem to test independent application in a new context.",
      shouldStopEarly,
      exhausted: false,
      isLabeledFallbackPractice: false,
      queuedJobId: null,
    };
  }

  // Priority 3: Any other unseen verified practice item
  const unseenOther = eligibleVerified.find(
    (i) => i.itemType !== "teach_seed" && !everSeenIds.has(i.id),
  );
  if (unseenOther) {
    return {
      item: unseenOther,
      reason: "Selected an unseen verified practice question for missing evidence.",
      shouldStopEarly,
      exhausted: false,
      isLabeledFallbackPractice: false,
      queuedJobId: null,
    };
  }

  // Priority 4: Older verified material (never exposed solution, never reserved delayed)
  const olderEligible = eligibleVerified.find((i) => i.itemType !== "teach_seed") ?? eligibleVerified[0];
  if (olderEligible) {
    return {
      item: olderEligible,
      reason: "Revisiting older verified material to check stability.",
      shouldStopEarly,
      exhausted: false,
      isLabeledFallbackPractice: false,
      queuedJobId: null,
    };
  }

  // Bank exhausted: queue background item generation and offer labeled practice if unverified non-delayed item exists
  const queuedJob = await enqueueItemGeneration(db, {
    userId: params.userId,
    objectiveId: params.objectiveId,
  });

  const labeledFallback =
    allItems.find(
      (i) => !i.isReservedForDelayed && !exposedSolutionIds.has(i.id) && !seenInSessionIds.has(i.id),
    ) ?? null;

  return {
    item: labeledFallback,
    reason:
      "Verified question bank is exhausted; queued more items in the background and offering labeled practice.",
    shouldStopEarly,
    exhausted: true,
    isLabeledFallbackPractice: Boolean(labeledFallback),
    queuedJobId: queuedJob.id,
  };
}
