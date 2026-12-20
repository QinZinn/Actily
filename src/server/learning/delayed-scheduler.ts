import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  delayedTasks,
  flashcards,
  objectives,
  practiceItems,
} from "@/server/db/schema";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import type { EvidenceState } from "@/lib/types/domain";
import { systemClock, type Clock } from "./clock";
import {
  registerStudyServiceHooks,
  startOrResumeStudySession,
} from "./study-service";

export const DELAYED_CHECK_DAYS = 7;

export async function scheduleDelayedTaskIfEligible(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    triggerEvidenceEventId: string | null;
    clock?: Clock;
    allowAdditional?: boolean;
  },
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const existing = await db
    .select()
    .from(delayedTasks)
    .where(
      and(
        eq(delayedTasks.userId, params.userId),
        eq(delayedTasks.objectiveId, params.objectiveId),
      ),
    );

  if (!params.allowAdditional && existing.length > 0) {
    return existing[0];
  }

  const usedItemIds = new Set(existing.map((t) => t.practiceItemId));
  const reservedItems = await db
    .select()
    .from(practiceItems)
    .where(
      and(
        eq(practiceItems.objectiveId, params.objectiveId),
        eq(practiceItems.isReservedForDelayed, true),
        eq(practiceItems.validationStatus, "verified"),
      ),
    )
    .orderBy(asc(practiceItems.createdAt));

  const unseenReserved = reservedItems.find((i) => !usedItemIds.has(i.id));
  if (!unseenReserved) return null;

  const scheduledFor = new Date(now.getTime() + DELAYED_CHECK_DAYS * 24 * 60 * 60 * 1000);
  const [created] = await db
    .insert(delayedTasks)
    .values({
      userId: params.userId,
      objectiveId: params.objectiveId,
      practiceItemId: unseenReserved.id,
      triggerEvidenceEventId: params.triggerEvidenceEventId,
      scheduledFor,
      status: "scheduled",
      interveningPracticeCount: 0,
      createdAt: now,
    })
    .returning();
  return created;
}

export async function incrementInterveningPractice(
  db: ActilyDb,
  userId: string,
  objectiveId: string,
): Promise<void> {
  await db
    .update(delayedTasks)
    .set({
      interveningPracticeCount: sql`${delayedTasks.interveningPracticeCount} + 1`,
    })
    .where(
      and(
        eq(delayedTasks.userId, userId),
        eq(delayedTasks.objectiveId, objectiveId),
        or(eq(delayedTasks.status, "scheduled"), eq(delayedTasks.status, "due")),
      ),
    );
}

export async function getReviewQueue(
  db: ActilyDb,
  userId: string,
  clock: Clock = systemClock,
) {
  const now = clock.now();

  const allDelayed = await db
    .select()
    .from(delayedTasks)
    .where(eq(delayedTasks.userId, userId))
    .orderBy(asc(delayedTasks.scheduledFor));

  const dueDelayed = allDelayed.filter((task) => {
    if (task.status === "completed") return false;
    if (task.snoozedUntil && task.snoozedUntil > now) return false;
    return task.scheduledFor <= now;
  });

  // Mark due tasks cleanly
  for (const task of dueDelayed) {
    if (task.status === "scheduled" || task.status === "snoozed") {
      await db
        .update(delayedTasks)
        .set({ status: "due" })
        .where(eq(delayedTasks.id, task.id));
      task.status = "due";
    }
  }

  const allCards = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.userId, userId))
    .orderBy(asc(flashcards.dueAt));

  const objectiveIds = [
    ...new Set([
      ...allDelayed.map((d) => d.objectiveId),
      ...allCards.map((c) => c.objectiveId),
    ]),
  ];

  const objRows =
    objectiveIds.length > 0
      ? await db
          .select()
          .from(objectives)
          .where(inArray(objectives.id, objectiveIds))
      : [];
  const objById = new Map(objRows.map((o) => [o.id, o]));

  const delayedItemIds = dueDelayed.map((d) => d.practiceItemId);
  const delayedItems =
    delayedItemIds.length > 0
      ? await db
          .select()
          .from(practiceItems)
          .where(inArray(practiceItems.id, delayedItemIds))
      : [];
  const itemById = new Map(delayedItems.map((i) => [i.id, i]));

  // Map objectiveId -> active due delayedTaskId to gate related flashcards so they NEVER leak the answer!
  const dueDelayedByObjective = new Map<string, string>();
  for (const d of dueDelayed) {
    if (!dueDelayedByObjective.has(d.objectiveId)) {
      dueDelayedByObjective.set(d.objectiveId, d.id);
    }
  }

  const suggestedCards = allCards
    .filter((c) => c.status === "suggested")
    .map((c) => ({
      ...c,
      objectiveTitle: objById.get(c.objectiveId)?.title ?? "Study objective",
      gatedByDelayedTaskId: dueDelayedByObjective.get(c.objectiveId) ?? null,
    }));

  const dueCards = allCards
    .filter((c) => {
      if (c.status !== "accepted") return false;
      if (c.snoozedUntil && c.snoozedUntil > now) return false;
      return c.dueAt <= now;
    })
    .map((c) => ({
      ...c,
      objectiveTitle: objById.get(c.objectiveId)?.title ?? "Study objective",
      gatedByDelayedTaskId: dueDelayedByObjective.get(c.objectiveId) ?? null,
    }));

  const upcomingDelayedTasks = allDelayed
    .filter((t) => t.status !== "completed" && !dueDelayed.some((d) => d.id === t.id))
    .map((t) => ({
      ...t,
      objectiveTitle: objById.get(t.objectiveId)?.title ?? "Study objective",
    }));

  return {
    now: now.toISOString(),
    // Delayed tasks are ALWAYS returned in a primary section before flashcards
    dueDelayedTasks: dueDelayed.map((t) => ({
      ...t,
      objectiveTitle: objById.get(t.objectiveId)?.title ?? "Study objective",
      promptPreview: itemById.get(t.practiceItemId)?.prompt ?? "",
    })),
    upcomingDelayedTasks,
    dueCards,
    suggestedCards,
    totalAcceptedCards: allCards.filter((c) => c.status === "accepted").length,
  };
}

export async function startDelayedCheckSession(
  db: ActilyDb,
  userId: string,
  delayedTaskId: string,
  clock: Clock = systemClock,
) {
  const [task] = await db
    .select()
    .from(delayedTasks)
    .where(eq(delayedTasks.id, delayedTaskId))
    .limit(1);
  if (!task) throw new NotFoundError("Delayed application task not found");
  assertResourceOwner(userId, task.userId, false);

  if (task.status === "completed") {
    throw new BadRequestError("This delayed application check has already been completed.");
  }

  return startOrResumeStudySession(db, {
    userId,
    objectiveId: task.objectiveId,
    mode: "practice",
    forceNew: true,
    sessionType: "delayed_check",
    delayedTaskId: task.id,
    fixedPracticeItemId: task.practiceItemId,
  });
}

export async function completeDelayedTask(
  db: ActilyDb,
  params: {
    userId: string;
    delayedTaskId: string;
    outcome: EvidenceState;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const [task] = await db
    .select()
    .from(delayedTasks)
    .where(eq(delayedTasks.id, params.delayedTaskId))
    .limit(1);
  if (!task) throw new NotFoundError("Delayed task not found");
  assertResourceOwner(params.userId, task.userId, false);

  const actualDelaySeconds = Math.max(
    0,
    Math.floor((now.getTime() - task.createdAt.getTime()) / 1000),
  );

  const [updated] = await db
    .update(delayedTasks)
    .set({
      status: "completed",
      completedAt: now,
      actualDelaySeconds,
      outcome: params.outcome,
    })
    .where(eq(delayedTasks.id, task.id))
    .returning();

  // If assisted, needs_recheck, or not yet independently established, schedule a fresh 7-day follow-up when a second reserved item is available
  if (
    params.outcome === "with_help" ||
    params.outcome === "needs_recheck" ||
    params.outcome === "not_attempted"
  ) {
    await scheduleDelayedTaskIfEligible(db, {
      userId: params.userId,
      objectiveId: task.objectiveId,
      triggerEvidenceEventId: task.triggerEvidenceEventId,
      clock,
      allowAdditional: true,
    });
  }

  return updated;
}

export async function snoozeDelayedTask(
  db: ActilyDb,
  userId: string,
  delayedTaskId: string,
  days: number,
  clock: Clock = systemClock,
) {
  const now = clock.now();
  const safeDays = Math.min(Math.max(1, Math.round(days)), 14);

  const [task] = await db
    .select()
    .from(delayedTasks)
    .where(eq(delayedTasks.id, delayedTaskId))
    .limit(1);
  if (!task) throw new NotFoundError("Delayed task not found");
  assertResourceOwner(userId, task.userId, false);

  const snoozedUntil = new Date(now.getTime() + safeDays * 24 * 60 * 60 * 1000);
  const [updated] = await db
    .update(delayedTasks)
    .set({
      status: "snoozed",
      snoozedUntil,
    })
    .where(eq(delayedTasks.id, task.id))
    .returning();
  return updated;
}

export function wireDelayedSchedulerHooks(db: ActilyDb): void {
  registerStudyServiceHooks({
    onIndependentTransfer: async ({ userId, objectiveId, triggerEvidenceEventId, clock }) => {
      await scheduleDelayedTaskIfEligible(db, {
        userId,
        objectiveId,
        triggerEvidenceEventId,
        clock,
      });
    },
    onPracticeAttemptRecorded: async ({ userId, objectiveId }) => {
      await incrementInterveningPractice(db, userId, objectiveId);
    },
    onDelayedCheckCompleted: async ({ userId, delayedTaskId, outcome, clock }) => {
      await completeDelayedTask(db, {
        userId,
        delayedTaskId,
        outcome,
        clock,
      });
    },
  });
}
