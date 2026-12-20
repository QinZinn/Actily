import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedStarterUnits } from "@/server/db/seed";
import { createGuestUser } from "@/server/auth/service";
import {
  cardReviews,
  delayedTasks,
  flashcards,
  itemExposures,
  objectiveEvidence,
  objectives,
  practiceItems,
} from "@/server/db/schema";
import { createMutableClock } from "@/server/learning/clock";
import { selectNextPracticeItem } from "@/server/learning/selector";
import { createFlashcard, mergeFlashcards, rateFlashcard } from "@/server/learning/fsrs";
import {
  getReviewQueue,
  scheduleDelayedTaskIfEligible,
  snoozeDelayedTask,
  startDelayedCheckSession,
  wireDelayedSchedulerHooks,
} from "@/server/learning/delayed-scheduler";
import {
  disputeEvidenceEvent,
  getInsightsDashboard,
} from "@/server/learning/insights-service";
import {
  startOrResumeStudySession,
  submitPracticeAttempt,
} from "@/server/learning/study-service";
import type { AiProvider } from "@/server/ai/provider";

function makePassAiProvider(): AiProvider {
  return {
    async completeChat() {
      return { content: "Great work applying the idea to a fresh problem.", modelId: "test/may" };
    },
    async completeJson<T>(req: Parameters<AiProvider["completeJson"]>[0]) {
      const parsed = JSON.parse(String(req.messages[1].content)) as {
        objectiveId: string;
        learnerTurns: Array<{ id: string }>;
      };
      const latest = parsed.learnerTurns[parsed.learnerTurns.length - 1];
      return {
        data: {
          action: "record_success",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latest.id],
          reason: "Independent justification confirmed.",
          misconception: "resolved",
          evidenceUpdates: [{ dimension: "transfer", newState: "independent" }],
          nextItemId: null,
        } as T,
        modelId: "test/jev",
        rawText: "{}",
      };
    },
    async createEmbedding() {
      return null;
    },
    async extractOcrFromPdfPage() {
      return null;
    },
  };
}

describe("Task 6: Adaptive selector, FSRS (0.90), 7-day delayed checks (simulated clock), and Insights", () => {
  it("prioritizes confirmed misconceptions then unseen transfer, excludes exposed/unverified/reserved items", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const user = await createGuestUser(db);
      const [fractionsObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "compare-fractions"));

      const session = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "practice",
      });

      // Set confirmed un-retested misconception
      await db
        .update(objectiveEvidence)
        .set({
          confirmedMisconception: "smaller-denominator-always-larger",
          misconceptionRetested: false,
        })
        .where(eq(objectiveEvidence.userId, user.id));

      const firstPick = await selectNextPracticeItem(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        sessionId: session.session.id,
      });
      expect(firstPick.item).not.toBeNull();
      expect(firstPick.item?.isReservedForDelayed).toBe(false);
      expect(firstPick.reason).toMatch(/misconception/i);

      // Expose solution on that item -> selector must never pick it again, and must never pick reserved delayed items
      await db.insert(itemExposures).values({
        userId: user.id,
        practiceItemId: firstPick.item!.id,
        sessionId: session.session.id,
        solutionRevealed: true,
        assisted: true,
      });

      const secondPick = await selectNextPracticeItem(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        sessionId: session.session.id,
      });
      expect(secondPick.item?.id).not.toBe(firstPick.item?.id);
      expect(secondPick.item?.isReservedForDelayed).toBe(false);

      // Verify NO pick ever returns an isReservedForDelayed item
      const allReservedIds = new Set(
        (
          await db
            .select()
            .from(practiceItems)
            .where(eq(practiceItems.objectiveId, fractionsObj.id))
        )
          .filter((i) => i.isReservedForDelayed)
          .map((i) => i.id),
      );
      expect(allReservedIds.size).toBeGreaterThanOrEqual(2);
      expect(allReservedIds.has(secondPick.item?.id ?? "")).toBe(false);
    } finally {
      await close();
    }
  });

  it("schedules FSRS cards at 0.90 retention, enforces idempotency, and never updates Transfer/Retention from card ratings", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const user = await createGuestUser(db);
      const [corrObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "correlation-vs-causation"));

      const clock = createMutableClock(new Date("2026-12-20T10:00:00Z"));
      const card1 = await createFlashcard(db, {
        userId: user.id,
        objectiveId: corrObj.id,
        front: "Why doesn't correlation prove causation?",
        back: "A confounding common cause or reverse causality may explain the co-movement.",
        origin: "passage",
        clock,
      });
      const card2 = await createFlashcard(db, {
        userId: user.id,
        objectiveId: corrObj.id,
        front: "What is a confounder?",
        back: "A third variable that drives both correlated variables.",
        origin: "manual",
        clock,
      });

      // Merge two cards cleanly
      const merged = await mergeFlashcards(db, user.id, card2.id, card1.id);
      expect(merged.back).toContain("third variable");

      // Rate Good with idempotency key
      const firstRate = await rateFlashcard(db, {
        userId: user.id,
        cardId: card1.id,
        rating: "good",
        idempotencyKey: "rate-1",
        clock,
      });
      expect(firstRate.card.dueAt.getTime()).toBeGreaterThan(clock.now().getTime());

      // Duplicate rating with same idempotencyKey does NOT duplicate review logs
      const replayRate = await rateFlashcard(db, {
        userId: user.id,
        cardId: card1.id,
        rating: "good",
        idempotencyKey: "rate-1",
        clock,
      });
      expect(replayRate.idempotentReplay).toBe(true);

      const logs = await db.select().from(cardReviews).where(eq(cardReviews.cardId, card1.id));
      expect(logs).toHaveLength(1);

      // Card rating may promote Recall to independent, NEVER Transfer or Retention
      const [ev] = await db
        .select()
        .from(objectiveEvidence)
        .where(eq(objectiveEvidence.userId, user.id));
      expect(ev.recallState).toBe("independent");
      expect(ev.transferState).toBe("not_attempted");
      expect(ev.retentionState).toBe("not_attempted");
    } finally {
      await close();
    }
  });

  it("verifies 7-day delayed task scheduling, leakage prevention before cards, simulated clock completion, and Insights dispute/retry", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      wireDelayedSchedulerHooks(db);

      const user = await createGuestUser(db);
      const [fractionsObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "compare-fractions"));

      const clock = createMutableClock(new Date("2026-12-20T09:00:00Z"));
      const ai = makePassAiProvider();

      // Create a related flashcard so we can verify delayed check is ordered BEFORE it and gates it
      const card = await createFlashcard(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        front: "How to compare 4/9 and 3/7?",
        back: "Use common denominator 63: 28/63 vs 27/63.",
        origin: "manual",
        clock,
      });

      const items = await db
        .select()
        .from(practiceItems)
        .where(eq(practiceItems.objectiveId, fractionsObj.id));
      const transferItems = items.filter((i) => i.itemType === "transfer" && !i.isReservedForDelayed);

      const session = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "practice",
      });

      // Independent Transfer triggers automatic 7-day delayed task on a reserved unseen item
      const transferRes = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[0].id,
        content: "5/6 is larger because 3/4 = 9/12 and 5/6 = 10/12.",
        idempotencyKey: "tr-1",
        aiProvider: ai,
        clock,
      });
      expect(transferRes.evidence.transferState).toBe("independent");

      const tasksAfterTransfer = await db
        .select()
        .from(delayedTasks)
        .where(eq(delayedTasks.userId, user.id));
      expect(tasksAfterTransfer).toHaveLength(1);
      const delayedTask = tasksAfterTransfer[0];
      expect(delayedTask.status).toBe("scheduled");

      // Intervening practice increments interveningPracticeCount
      await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[1].id,
        content: "5/8 is larger because 5/8 = 15/24 and 7/12 = 14/24.",
        idempotencyKey: "tr-2",
        aiProvider: ai,
        clock,
      });

      // Before 7 days: delayed task is NOT due yet
      clock.advanceByDays(3);
      const queueDay3 = await getReviewQueue(db, user.id, clock);
      expect(queueDay3.dueDelayedTasks).toHaveLength(0);

      // Advance past 7 days (+4 days + 2 hours = 7d 2h)
      clock.advanceByDays(4);
      clock.advanceByHours(2);

      const queueDay7 = await getReviewQueue(db, user.id, clock);
      expect(queueDay7.dueDelayedTasks).toHaveLength(1);
      expect(queueDay7.dueDelayedTasks[0].id).toBe(delayedTask.id);
      // Related flashcard is gated by the due delayed check to avoid revealing its answer!
      const gatedCard = queueDay7.dueCards.find((c) => c.id === card.id);
      expect(gatedCard?.gatedByDelayedTaskId).toBe(delayedTask.id);

      // Start delayed check session & complete it independently -> updates Retention & records actualDelaySeconds
      const delayedSession = await startDelayedCheckSession(db, user.id, delayedTask.id, clock);
      expect(delayedSession.session.sessionType).toBe("delayed_check");

      const delayedSubmit = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: delayedSession.session.id,
        practiceItemId: delayedTask.practiceItemId,
        content: "4/9 is larger because 4/9 = 28/63 and 3/7 = 27/63.",
        idempotencyKey: "del-1",
        aiProvider: ai,
        clock,
      });
      expect(delayedSubmit.evidence.retentionState).toBe("independent");

      const [completedTask] = await db
        .select()
        .from(delayedTasks)
        .where(eq(delayedTasks.id, delayedTask.id));
      expect(completedTask.status).toBe("completed");
      expect(completedTask.interveningPracticeCount).toBeGreaterThanOrEqual(1);
      expect(completedTask.actualDelaySeconds).toBeGreaterThanOrEqual(7 * 24 * 3600);

      // Snooze helper test on a fresh delayed task
      const extraTask = await scheduleDelayedTaskIfEligible(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        triggerEvidenceEventId: null,
        clock,
        allowAdditional: true,
      });
      expect(extraTask).not.toBeNull();
      const snoozed = await snoozeDelayedTask(db, user.id, extraTask!.id, 2, clock);
      expect(snoozed.status).toBe("snoozed");

      // Insights dashboard & Dispute -> retry workflow
      const insights = await getInsightsDashboard(db, user.id);
      expect(insights.objectives.length).toBeGreaterThanOrEqual(2);
      expect(insights.timeline.length).toBeGreaterThanOrEqual(2);

      const disputed = await disputeEvidenceEvent(db, {
        userId: user.id,
        eventId: insights.timeline[0].id,
        note: "I meant common denominator 63, please let me retry.",
      });
      expect(disputed.event.disputed).toBe(true);
      expect(disputed.retrySession.session.objectiveId).toBe(fractionsObj.id);
    } finally {
      await close();
    }
  });
});
