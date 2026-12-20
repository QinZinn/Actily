import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type Card,
  type Grade,
} from "ts-fsrs";
import { and, eq, lte, or } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  cardReviews,
  delayedTasks,
  evidenceEvents,
  flashcards,
  objectiveEvidence,
} from "@/server/db/schema";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import type { FsrsRating } from "@/lib/types/domain";
import { ensureObjectiveEvidence } from "./study-service";
import { systemClock, type Clock } from "./clock";

export const DEFAULT_FSRS_RETENTION = 0.9;

const fsrsEngine = fsrs(
  generatorParameters({
    request_retention: DEFAULT_FSRS_RETENTION,
    enable_fuzz: false,
  }),
);

function mapRating(rating: FsrsRating): Grade {
  switch (rating) {
    case "again":
      return Rating.Again;
    case "hard":
      return Rating.Hard;
    case "good":
      return Rating.Good;
    case "easy":
      return Rating.Easy;
  }
}

function hydrateCard(stateJson: Record<string, unknown>, now: Date): Card {
  if (!stateJson || Object.keys(stateJson).length === 0) {
    return createEmptyCard(now);
  }
  const raw = stateJson as Record<string, unknown>;
  return {
    due: raw.due ? new Date(String(raw.due)) : now,
    stability: Number(raw.stability ?? 0),
    difficulty: Number(raw.difficulty ?? 0),
    elapsed_days: Number(raw.elapsed_days ?? 0),
    scheduled_days: Number(raw.scheduled_days ?? 0),
    learning_steps: Number(raw.learning_steps ?? 0),
    reps: Number(raw.reps ?? 0),
    lapses: Number(raw.lapses ?? 0),
    state: Number(raw.state ?? 0),
    last_review: raw.last_review ? new Date(String(raw.last_review)) : undefined,
  } as Card;
}

function serializeCard(card: Card): Record<string, unknown> {
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.toISOString() : null,
  };
}

export async function createFlashcard(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    front: string;
    back: string;
    sourcePassageId?: string | null;
    origin?: "passage" | "misconception" | "mistake" | "manual";
    status?: "suggested" | "accepted" | "dismissed";
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();
  const initialCard = createEmptyCard(now);

  const [created] = await db
    .insert(flashcards)
    .values({
      userId: params.userId,
      objectiveId: params.objectiveId,
      sourcePassageId: params.sourcePassageId ?? null,
      front: params.front.trim(),
      back: params.back.trim(),
      origin: params.origin ?? "manual",
      status: params.status ?? "accepted",
      fsrsStateJson: serializeCard(initialCard),
      dueAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return created;
}

export async function updateFlashcard(
  db: ActilyDb,
  params: {
    userId: string;
    cardId: string;
    front?: string;
    back?: string;
    status?: "suggested" | "accepted" | "dismissed";
    snoozeDays?: number;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();
  const [card] = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.id, params.cardId))
    .limit(1);
  if (!card) throw new NotFoundError("Flashcard not found");
  assertResourceOwner(params.userId, card.userId, false);

  const snoozedUntil =
    params.snoozeDays && params.snoozeDays > 0
      ? new Date(now.getTime() + params.snoozeDays * 24 * 60 * 60 * 1000)
      : undefined;

  const [updated] = await db
    .update(flashcards)
    .set({
      ...(params.front !== undefined ? { front: params.front.trim() } : {}),
      ...(params.back !== undefined ? { back: params.back.trim() } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(snoozedUntil !== undefined ? { snoozedUntil } : {}),
      updatedAt: now,
    })
    .where(eq(flashcards.id, card.id))
    .returning();
  return updated;
}

export async function deleteFlashcard(
  db: ActilyDb,
  userId: string,
  cardId: string,
): Promise<void> {
  const [card] = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.id, cardId))
    .limit(1);
  if (!card) throw new NotFoundError("Flashcard not found");
  assertResourceOwner(userId, card.userId, false);
  await db.delete(flashcards).where(eq(flashcards.id, card.id));
}

export async function mergeFlashcards(
  db: ActilyDb,
  userId: string,
  sourceCardId: string,
  targetCardId: string,
) {
  if (sourceCardId === targetCardId) {
    throw new BadRequestError("Choose two different flashcards to merge.");
  }
  const [source] = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.id, sourceCardId))
    .limit(1);
  const [target] = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.id, targetCardId))
    .limit(1);
  if (!source || !target) throw new NotFoundError("Flashcard not found");
  assertResourceOwner(userId, source.userId, false);
  assertResourceOwner(userId, target.userId, false);

  const mergedFront = `${target.front}\n\n• ${source.front}`;
  const mergedBack = `${target.back}\n\n• ${source.back}`;

  const [updatedTarget] = await db
    .update(flashcards)
    .set({
      front: mergedFront,
      back: mergedBack,
      status: "accepted",
      updatedAt: new Date(),
    })
    .where(eq(flashcards.id, target.id))
    .returning();

  await db.delete(flashcards).where(eq(flashcards.id, source.id));
  return updatedTarget;
}

export async function rateFlashcard(
  db: ActilyDb,
  params: {
    userId: string;
    cardId: string;
    rating: FsrsRating;
    idempotencyKey?: string;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const now = clock.now();

  const [card] = await db
    .select()
    .from(flashcards)
    .where(eq(flashcards.id, params.cardId))
    .limit(1);
  if (!card) throw new NotFoundError("Flashcard not found");
  assertResourceOwner(params.userId, card.userId, false);

  // Server-side delayed-check gate: block rating cards while a related delayed check is due
  const dueDelayedForObj = await db
    .select()
    .from(delayedTasks)
    .where(
      and(
        eq(delayedTasks.userId, params.userId),
        eq(delayedTasks.objectiveId, card.objectiveId),
        or(
          eq(delayedTasks.status, "scheduled"),
          eq(delayedTasks.status, "due"),
          eq(delayedTasks.status, "snoozed"),
        ),
        lte(delayedTasks.scheduledFor, now),
      ),
    );
  const activeGatingTask = dueDelayedForObj.find(
    (t) => !t.snoozedUntil || t.snoozedUntil <= now,
  );
  if (activeGatingTask) {
    throw new BadRequestError(
      "Complete or snooze the due delayed application check for this objective before reviewing related flashcards.",
      "GATED_BY_DELAYED_CHECK",
    );
  }

  if (params.idempotencyKey) {
    const existingLog = await db
      .select()
      .from(cardReviews)
      .where(
        and(
          eq(cardReviews.userId, params.userId),
          eq(cardReviews.cardId, card.id),
          eq(cardReviews.idempotencyKey, params.idempotencyKey),
        ),
      )
      .limit(1);
    if (existingLog[0]) {
      return {
        card,
        review: existingLog[0],
        idempotentReplay: true,
      };
    }
  }

  const previousCard = hydrateCard(card.fsrsStateJson, now);
  const outcome = fsrsEngine.next(previousCard, now, mapRating(params.rating));
  const nextCard = outcome.card;

  const [updatedCard] = await db
    .update(flashcards)
    .set({
      status: "accepted",
      fsrsStateJson: serializeCard(nextCard),
      dueAt: nextCard.due,
      snoozedUntil: null,
      updatedAt: now,
    })
    .where(eq(flashcards.id, card.id))
    .returning();

  const [review] = await db
    .insert(cardReviews)
    .values({
      cardId: card.id,
      userId: params.userId,
      rating: params.rating,
      scheduledDays: Math.round(outcome.log.scheduled_days),
      elapsedDays: Math.round(outcome.log.elapsed_days),
      previousStateJson: serializeCard(previousCard),
      newStateJson: serializeCard(nextCard),
      reviewedAt: now,
      idempotencyKey: params.idempotencyKey ?? null,
    })
    .returning();

  // Recall-only update rule: FSRS ratings NEVER alter Explanation, Transfer, or Retention!
  const ev = await ensureObjectiveEvidence(db, params.userId, card.objectiveId);
  let nextRecall = ev.recallState;
  if ((params.rating === "good" || params.rating === "easy") && ev.recallState === "not_attempted") {
    nextRecall = "independent";
  } else if (params.rating === "again" && ev.recallState === "independent") {
    nextRecall = "needs_recheck";
  }

  if (nextRecall !== ev.recallState) {
    await db
      .update(objectiveEvidence)
      .set({ recallState: nextRecall, updatedAt: now })
      .where(and(eq(objectiveEvidence.id, ev.id)));

    await db.insert(evidenceEvents).values({
      userId: params.userId,
      objectiveId: card.objectiveId,
      dimension: "recall",
      previousState: ev.recallState,
      newState: nextRecall,
      rubricVersion: "fsrs-0.90",
      assisted: false,
      deferred: false,
      reason: `FSRS recall rating: ${params.rating}`,
      createdAt: now,
    });
  }

  return {
    card: updatedCard,
    review,
    idempotentReplay: false,
  };
}
