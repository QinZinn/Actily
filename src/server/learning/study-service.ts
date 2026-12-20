import { and, asc, desc, eq, isNull, lte, or } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  collections,
  delayedTasks,
  evidenceEvents,
  flashcards,
  itemExposures,
  jevDecisions,
  objectiveEvidence,
  objectives,
  passages,
  practiceItems,
  sessionTurns,
  sources,
  studySessions,
  users,
} from "@/server/db/schema";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import { AiProviderUnavailableError } from "@/server/ai/errors";
import { buildJevPrompt, buildMayPrompt, buildTutorPrompt } from "@/server/ai/prompts";
import type { AiProvider } from "@/server/ai/provider";
import type {
  CitationRef,
  EvidenceDimension,
  EvidenceState,
  SessionStatus,
  SessionSummaryPayload,
  StudyMode,
} from "@/lib/types/domain";
import { runVerifier, type VerifierResult } from "./verifiers";
import { validateAndNormalizeJevDecision } from "./jev-engine";
import { systemClock, type Clock } from "./clock";

export type EvidenceRow = typeof objectiveEvidence.$inferSelect;
export type SessionRow = typeof studySessions.$inferSelect;
export type TurnRow = typeof sessionTurns.$inferSelect;

export interface StudyServiceHooks {
  retrievePassages?: (params: {
    userId: string;
    objectiveId: string;
    sourceId: string | null;
    query: string;
    limit?: number;
  }) => Promise<CitationRef[]>;
  onIndependentTransfer?: (params: {
    userId: string;
    objectiveId: string;
    triggerEvidenceEventId: string;
    clock: Clock;
  }) => Promise<void>;
  onPracticeAttemptRecorded?: (params: {
    userId: string;
    objectiveId: string;
  }) => Promise<void>;
  onDelayedCheckCompleted?: (params: {
    userId: string;
    delayedTaskId: string;
    outcome: EvidenceState;
    clock: Clock;
  }) => Promise<void>;
}

const registeredHooks: StudyServiceHooks = {};

export function registerStudyServiceHooks(hooks: Partial<StudyServiceHooks>): void {
  Object.assign(registeredHooks, hooks);
}

export async function ensureObjectiveEvidence(
  db: ActilyDb,
  userId: string,
  objectiveId: string,
): Promise<EvidenceRow> {
  const existing = await db
    .select()
    .from(objectiveEvidence)
    .where(
      and(
        eq(objectiveEvidence.userId, userId),
        eq(objectiveEvidence.objectiveId, objectiveId),
      ),
    )
    .limit(1);
  if (existing[0]) return existing[0];

  const [created] = await db
    .insert(objectiveEvidence)
    .values({
      userId,
      objectiveId,
    })
    .returning();
  return created;
}

async function loadAuthorizedObjective(db: ActilyDb, userId: string, objectiveIdOrSlug: string) {
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(objectiveIdOrSlug);

  const rows = await db
    .select()
    .from(objectives)
    .where(
      isUuid
        ? eq(objectives.id, objectiveIdOrSlug)
        : and(
            eq(objectives.slug, objectiveIdOrSlug),
            or(eq(objectives.ownerId, userId), isNull(objectives.ownerId)),
          ),
    )
    .limit(1);
  const obj = rows[0];
  if (!obj) throw new NotFoundError("Objective not found");
  assertResourceOwner(userId, obj.ownerId, true);
  return obj;
}

export async function startOrResumeStudySession(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    mode?: StudyMode;
    forceNew?: boolean;
    sessionType?: "study" | "delayed_check";
    delayedTaskId?: string | null;
    fixedPracticeItemId?: string | null;
  },
) {
  const objective = await loadAuthorizedObjective(db, params.userId, params.objectiveId);
  const evidence = await ensureObjectiveEvidence(db, params.userId, objective.id);

  if (!params.forceNew && (params.sessionType ?? "study") === "study") {
    const existing = await db
      .select()
      .from(studySessions)
      .where(
        and(
          eq(studySessions.userId, params.userId),
          eq(studySessions.objectiveId, objective.id),
          eq(studySessions.sessionType, "study"),
          or(eq(studySessions.status, "active"), eq(studySessions.status, "paused")),
        ),
      )
      .orderBy(desc(studySessions.updatedAt))
      .limit(1);

    if (existing[0]) {
      const nextMode = params.mode ?? existing[0].activeMode;
      let session = existing[0];
      if (session.status === "paused" || session.activeMode !== nextMode) {
        const [updated] = await db
          .update(studySessions)
          .set({ status: "active", activeMode: nextMode, updatedAt: new Date() })
          .where(eq(studySessions.id, session.id))
          .returning();
        session = updated;
      }
      return getSessionDetails(db, params.userId, session.id);
    }
  }

  const allItems = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.objectiveId, objective.id))
    .orderBy(asc(practiceItems.createdAt));

  let initialItem =
    (params.fixedPracticeItemId
      ? allItems.find((i) => i.id === params.fixedPracticeItemId)
      : null) ??
    allItems.find((i) => !i.isReservedForDelayed && i.itemType === "teach_seed") ??
    allItems.find((i) => !i.isReservedForDelayed && i.validationStatus === "verified") ??
    allItems.find((i) => !i.isReservedForDelayed) ??
    null;

  const [session] = await db
    .insert(studySessions)
    .values({
      userId: params.userId,
      objectiveId: objective.id,
      sessionType: params.sessionType ?? "study",
      delayedTaskId: params.delayedTaskId ?? null,
      activeMode: params.mode ?? "teach",
      status: "active",
      activePracticeItemId: initialItem?.id ?? null,
    })
    .returning();

  // Seed May's opening focused question for Teach / Delayed check
  if (initialItem) {
    await db.insert(sessionTurns).values({
      sessionId: session.id,
      userId: params.userId,
      role: "may",
      mode: params.mode ?? "teach",
      content: initialItem.prompt,
      practiceItemId: initialItem.id,
    });
  }

  return getSessionDetails(db, params.userId, session.id);
}

export async function getSessionDetails(
  db: ActilyDb,
  userId: string,
  sessionId: string,
) {
  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(userId, session.userId, false);

  const [objective] = await db
    .select()
    .from(objectives)
    .where(eq(objectives.id, session.objectiveId))
    .limit(1);
  if (!objective) throw new NotFoundError("Objective not found");

  const evidence = await ensureObjectiveEvidence(db, userId, objective.id);
  const turns = await db
    .select()
    .from(sessionTurns)
    .where(eq(sessionTurns.sessionId, session.id))
    .orderBy(asc(sessionTurns.createdAt));

  const decisions = await db
    .select()
    .from(jevDecisions)
    .where(eq(jevDecisions.sessionId, session.id))
    .orderBy(asc(jevDecisions.createdAt));

  const objPassages = objective.sourceId
    ? await db
        .select()
        .from(passages)
        .where(eq(passages.sourceId, objective.sourceId))
        .orderBy(asc(passages.sequenceIndex))
    : [];

  const availableItems = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.objectiveId, objective.id))
    .orderBy(asc(practiceItems.createdAt));

  const activeItem =
    availableItems.find((i) => i.id === session.activePracticeItemId) ??
    availableItems.find((i) => !i.isReservedForDelayed && i.itemType !== "teach_seed") ??
    availableItems.find((i) => !i.isReservedForDelayed) ??
    null;

  const exposures = await db
    .select()
    .from(itemExposures)
    .where(
      and(eq(itemExposures.userId, userId), eq(itemExposures.sessionId, session.id)),
    );

  return {
    session,
    objective,
    evidence,
    turns,
    decisions,
    passages: objPassages,
    activeItem,
    exposures,
  };
}

export async function saveSessionDraft(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    draftText: string;
    activeMode?: StudyMode;
  },
) {
  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  const [updated] = await db
    .update(studySessions)
    .set({
      draftText: params.draftText,
      ...(params.activeMode ? { activeMode: params.activeMode } : {}),
      updatedAt: new Date(),
    })
    .where(eq(studySessions.id, session.id))
    .returning();
  return updated;
}

export async function updateSessionStatus(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    status: SessionStatus;
    activeMode?: StudyMode;
  },
) {
  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  const [updated] = await db
    .update(studySessions)
    .set({
      status: params.status,
      ...(params.activeMode ? { activeMode: params.activeMode } : {}),
      ...(params.status === "completed" ? { completedAt: new Date() } : {}),
      updatedAt: new Date(),
    })
    .where(eq(studySessions.id, session.id))
    .returning();
  return updated;
}

export async function revealAssistance(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    practiceItemId?: string | null;
    revealSolution?: boolean;
  },
) {
  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  const targetItemId = params.practiceItemId ?? session.activePracticeItemId;
  if (!targetItemId) {
    throw new BadRequestError("No active practice item to show a hint for.");
  }

  const [item] = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.id, targetItemId))
    .limit(1);
  if (!item) throw new NotFoundError("Practice item not found");

  const existing = await db
    .select()
    .from(itemExposures)
    .where(
      and(
        eq(itemExposures.userId, params.userId),
        eq(itemExposures.practiceItemId, item.id),
        eq(itemExposures.sessionId, session.id),
      ),
    )
    .limit(1);

  if (existing[0]) {
    await db
      .update(itemExposures)
      .set({
        assisted: true,
        solutionRevealed: existing[0].solutionRevealed || Boolean(params.revealSolution),
      })
      .where(eq(itemExposures.id, existing[0].id));
  } else {
    await db.insert(itemExposures).values({
      userId: params.userId,
      practiceItemId: item.id,
      sessionId: session.id,
      assisted: true,
      solutionRevealed: Boolean(params.revealSolution),
    });
  }

  return {
    practiceItemId: item.id,
    hintText: item.hintText ?? item.expectedReasoning,
    solutionText: params.revealSolution ? item.expectedReasoning : null,
    assisted: true,
  };
}

async function loadDefaultExcerpts(
  db: ActilyDb,
  sourceId: string | null,
  limit = 4,
): Promise<{ excerpts: CitationRef[]; hasNeedsReview: boolean }> {
  if (!sourceId) return { excerpts: [], hasNeedsReview: false };
  const [src] = await db.select().from(sources).where(eq(sources.id, sourceId)).limit(1);
  const rows = await db
    .select()
    .from(passages)
    .where(eq(passages.sourceId, sourceId))
    .orderBy(asc(passages.sequenceIndex))
    .limit(limit);

  return {
    hasNeedsReview: rows.some((r) => r.needsReview),
    excerpts: rows.map((r) => ({
      passageId: r.id,
      sourceId: r.sourceId,
      sourceTitle: src?.title ?? "Study material",
      pageNumber: r.pageNumber,
      sectionTitle: r.sectionTitle,
      quote: r.content,
      originalLanguage: r.originalLanguage,
    })),
  };
}

async function applyEvidenceUpdates(
  db: ActilyDb,
  params: {
    userId: string;
    objectiveId: string;
    rubricVersion: string;
    learnerTurnId: string;
    decisionId: string | null;
    reason: string;
    assisted: boolean;
    confirmedMisconception?: string | null;
    misconceptionResolved?: boolean;
    updates: Array<{ dimension: EvidenceDimension; newState: EvidenceState; deferred?: boolean }>;
    clock: Clock;
  },
): Promise<{ evidence: EvidenceRow; firstIndependentTransferEventId: string | null }> {
  const current = await ensureObjectiveEvidence(db, params.userId, params.objectiveId);
  const nextStates = {
    recallState: current.recallState,
    explanationState: current.explanationState,
    transferState: current.transferState,
    retentionState: current.retentionState,
    hasDeferredAttempt: current.hasDeferredAttempt,
    confirmedMisconception: current.confirmedMisconception,
    misconceptionRetested: current.misconceptionRetested,
  };

  let firstIndependentTransferEventId: string | null = null;

  for (const upd of params.updates) {
    const colKey = `${upd.dimension}State` as
      | "recallState"
      | "explanationState"
      | "transferState"
      | "retentionState";
    const previousState = nextStates[colKey];

    const [event] = await db
      .insert(evidenceEvents)
      .values({
        userId: params.userId,
        objectiveId: params.objectiveId,
        dimension: upd.dimension,
        previousState,
        newState: upd.newState,
        sourceTurnId: params.learnerTurnId,
        decisionId: params.decisionId,
        rubricVersion: params.rubricVersion,
        assisted: params.assisted,
        deferred: Boolean(upd.deferred),
        reason: params.reason,
        createdAt: params.clock.now(),
      })
      .returning();

    if (upd.deferred) {
      nextStates.hasDeferredAttempt = true;
    } else {
      nextStates[colKey] = upd.newState;
      if (
        upd.dimension === "transfer" &&
        upd.newState === "independent" &&
        previousState !== "independent"
      ) {
        firstIndependentTransferEventId = event.id;
      }
    }
  }

  if (params.confirmedMisconception) {
    nextStates.confirmedMisconception = params.confirmedMisconception;
    nextStates.misconceptionRetested = false;
  } else if (params.misconceptionResolved && current.confirmedMisconception) {
    nextStates.misconceptionRetested = true;
  }

  const [updated] = await db
    .update(objectiveEvidence)
    .set({
      ...nextStates,
      updatedAt: params.clock.now(),
    })
    .where(eq(objectiveEvidence.id, current.id))
    .returning();

  return { evidence: updated, firstIndependentTransferEventId };
}

function buildSessionSummary(
  learnerTurns: TurnRow[],
  latestReason: string,
  evidence: EvidenceRow,
): SessionSummaryPayload {
  const originalClaim = learnerTurns[0]?.content ?? null;
  const revision = learnerTurns.length > 1 ? learnerTurns[learnerTurns.length - 1].content : null;
  const unresolvedGaps: string[] = [];
  if (evidence.explanationState !== "independent") unresolvedGaps.push("Explanation not yet independent");
  if (evidence.transferState !== "independent") unresolvedGaps.push("Transfer to an unseen case not yet independent");
  if (evidence.confirmedMisconception && !evidence.misconceptionRetested) {
    unresolvedGaps.push(`Retest misconception: ${evidence.confirmedMisconception}`);
  }

  return {
    originalClaim,
    revision,
    successfulAction: latestReason,
    nextStep:
      unresolvedGaps.length === 0
        ? "Explanation and transfer are independently supported—you can move on or revisit during Review."
        : unresolvedGaps[0],
    unresolvedGaps,
  };
}

export async function submitTeachTurn(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    content: string;
    idempotencyKey?: string;
    aiProvider: AiProvider;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const trimmed = params.content.trim();
  if (!trimmed) throw new BadRequestError("Please enter an explanation before submitting.");

  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  // Idempotency check
  if (params.idempotencyKey) {
    const existingTurn = await db
      .select()
      .from(sessionTurns)
      .where(
        and(
          eq(sessionTurns.sessionId, session.id),
          eq(sessionTurns.idempotencyKey, params.idempotencyKey),
        ),
      )
      .limit(1);
    if (existingTurn[0]) {
      const [existingDecision] = await db
        .select()
        .from(jevDecisions)
        .where(eq(jevDecisions.learnerTurnId, existingTurn[0].id))
        .limit(1);
      const allTurns = await db
        .select()
        .from(sessionTurns)
        .where(eq(sessionTurns.sessionId, session.id))
        .orderBy(asc(sessionTurns.createdAt));
      const idx = allTurns.findIndex((t) => t.id === existingTurn[0].id);
      const mayTurn = allTurns[idx + 1] ?? allTurns[allTurns.length - 1];
      const evidence = await ensureObjectiveEvidence(db, params.userId, session.objectiveId);
      return {
        learnerTurn: existingTurn[0],
        mayTurn,
        decision: existingDecision,
        evidence,
        summary: session.summaryJson,
        idempotentReplay: true,
      };
    }
  }

  const [objective] = await db
    .select()
    .from(objectives)
    .where(eq(objectives.id, session.objectiveId))
    .limit(1);
  if (!objective) throw new NotFoundError("Objective not found");

  const [userRow] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);
  const evidence = await ensureObjectiveEvidence(db, params.userId, objective.id);

  const priorTurns = await db
    .select()
    .from(sessionTurns)
    .where(eq(sessionTurns.sessionId, session.id))
    .orderBy(asc(sessionTurns.createdAt));

  const priorDecisions = await db
    .select()
    .from(jevDecisions)
    .where(eq(jevDecisions.sessionId, session.id))
    .orderBy(desc(jevDecisions.createdAt));

  const allItems = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.objectiveId, objective.id));

  const activeItem =
    allItems.find((i) => i.id === session.activePracticeItemId) ??
    allItems.find((i) => !i.isReservedForDelayed && i.itemType === "teach_seed") ??
    allItems.find((i) => !i.isReservedForDelayed);

  // Check if assistance was revealed on the active item
  const exposures = await db
    .select()
    .from(itemExposures)
    .where(
      and(eq(itemExposures.userId, params.userId), eq(itemExposures.sessionId, session.id)),
    );
  const activeExposure = activeItem
    ? exposures.find((e) => e.practiceItemId === activeItem.id)
    : null;
  const assistanceRevealed = Boolean(activeExposure?.assisted);

  // Determine verifier pair: if May just challenged with a contrasting pair (e.g., 1/3 vs 3/5), check against that pair if mentioned
  const priorUnconfirmed = priorDecisions[0]?.misconception === "unconfirmed";
  const baseSpec = (activeItem?.verifierSpecJson ?? {}) as Record<string, unknown>;
  let verifierSpec = baseSpec;
  if (
    priorUnconfirmed &&
    baseSpec.contrastingPair &&
    typeof baseSpec.contrastingPair === "object"
  ) {
    const pair = baseSpec.contrastingPair as { left?: string; right?: string };
    if (
      pair.left &&
      pair.right &&
      (trimmed.includes(pair.left) || trimmed.includes(pair.right) || /^\s*yes\b/i.test(trimmed))
    ) {
      verifierSpec = { ...baseSpec, left: pair.left, right: pair.right };
    }
  }

  const { excerpts, hasNeedsReview } = await loadDefaultExcerpts(db, objective.sourceId, 4);
  const verifierResult = runVerifier({
    domain: objective.domain,
    rubric: objective.rubricJson,
    verifierSpec,
    learnerText: trimmed,
    hasUnverifiedSource: hasNeedsReview,
  });

  // Candidate next items exclude exposed solutions, unverified items, and reserved delayed items
  const exposedSolutionIds = new Set(
    exposures.filter((e) => e.solutionRevealed).map((e) => e.practiceItemId),
  );
  const candidateItems = allItems.filter(
    (i) =>
      i.validationStatus === "verified" &&
      !i.isReservedForDelayed &&
      !exposedSolutionIds.has(i.id) &&
      i.id !== activeItem?.id,
  );

  // Build prompt for Jev BEFORE mutating turns so an OpenRouter 503 preserves drafts cleanly!
  const syntheticTurnId = "pending-learner-turn";
  const learnerTurnsForJev = [
    ...priorTurns
      .filter((t) => t.role === "learner")
      .map((t) => ({ id: t.id, content: t.content, assisted: t.assistanceRevealed })),
    { id: syntheticTurnId, content: trimmed, assisted: assistanceRevealed },
  ];
  const mayTurnsForJev = priorTurns
    .filter((t) => t.role === "may")
    .map((t) => ({ id: t.id, content: t.content, isFlawedExample: t.isFlawedExample }));

  const jevPrompt = buildJevPrompt({
    objectiveId: objective.id,
    objectiveTitle: objective.title,
    rubric: objective.rubricJson,
    excerpts,
    learnerTurns: learnerTurnsForJev,
    mayTurns: mayTurnsForJev,
    priorEvidence: {
      recall: evidence.recallState,
      explanation: evidence.explanationState,
      transfer: evidence.transferState,
      retention: evidence.retentionState,
      confirmedMisconception: evidence.confirmedMisconception,
    },
    assistanceRevealedOnCurrentItem: assistanceRevealed,
    verifierResult,
    substantiveTurnsUsed: session.substantiveTurnCount,
    maxSubstantiveTurns: 6,
    candidateNextItems: candidateItems.map((c) => ({
      id: c.id,
      prompt: c.prompt,
      itemType: c.itemType,
    })),
  });

  // Call Jev via OpenRouter (if 503/unavailable, throws BEFORE writing any turn and preserves draftText!)
  const jevResponse = await params.aiProvider.completeJson<Record<string, unknown>>({
    role: "jev",
    messages: [
      { role: "system", content: jevPrompt.system },
      { role: "user", content: jevPrompt.user },
    ],
  });

  const nextUnproductiveStreak =
    verifierResult.reasoningStatus === "complete" ? 0 : session.unproductiveStreak + 1;
  const nextSubstantiveCount = session.substantiveTurnCount + 1;

  // Validate Jev decision & call May BEFORE persisting any DB rows so a May 503 leaves zero orphaned turns!
  const previewLearnerIds = new Set([
    ...priorTurns.filter((t) => t.role === "learner").map((t) => t.id),
    syntheticTurnId,
  ]);
  const validated = validateAndNormalizeJevDecision(jevResponse.data, {
    objectiveId: objective.id,
    validLearnerTurnIds: previewLearnerIds,
    allowedNextItemIds: new Set(candidateItems.map((c) => c.id)),
    assistanceRevealed,
    priorMisconceptionUnconfirmed: priorUnconfirmed,
    verifierResult,
    priorEvidence: evidence,
    substantiveTurnCount: nextSubstantiveCount,
    unproductiveStreak: nextUnproductiveStreak,
  });

  // For delayed_check sessions, map complete success onto Retention dimension
  if (session.sessionType === "delayed_check" && verifierResult.reasoningStatus === "complete") {
    validated.evidenceUpdates = [
      {
        dimension: "retention",
        newState: assistanceRevealed ? "with_help" : "independent",
      },
    ];
    validated.action = "record_success";
  }

  const nextItem = validated.nextItemId
    ? candidateItems.find((c) => c.id === validated.nextItemId) ?? null
    : null;

  const mayPrompt = buildMayPrompt({
    objectiveTitle: objective.title,
    studyLanguage: userRow?.studyLanguage ?? "en",
    decision: validated,
    activePrompt: activeItem?.prompt ?? objective.title,
    nextItemPrompt: nextItem?.prompt ?? null,
    recentTranscript: [
      ...priorTurns.slice(-6).map((t) => ({ role: t.role, content: t.content })),
      { role: "learner", content: trimmed },
    ],
    includeVisualAidNote: validated.attachVisualAid ? validated.attachVisualAid.caption : null,
  });

  const mayResponse = await params.aiProvider.completeChat({
    role: "may",
    messages: [
      { role: "system", content: mayPrompt.system },
      { role: "user", content: mayPrompt.user },
    ],
  });

  // Persist learnerTurn, jevDecision, and mayTurn atomically now that both Jev and May succeeded
  const [learnerTurn] = await db
    .insert(sessionTurns)
    .values({
      sessionId: session.id,
      userId: params.userId,
      role: "learner",
      mode: "teach",
      content: trimmed,
      practiceItemId: activeItem?.id ?? null,
      assistanceRevealed,
      idempotencyKey: params.idempotencyKey ?? null,
      createdAt: clock.now(),
    })
    .returning();

  const rawData = { ...jevResponse.data };
  if (Array.isArray(rawData.evidenceTurnIds)) {
    rawData.evidenceTurnIds = rawData.evidenceTurnIds.map((id) =>
      id === syntheticTurnId ? learnerTurn.id : id,
    );
  }
  const finalEvidenceTurnIds = validated.evidenceTurnIds.map((id) =>
    id === syntheticTurnId ? learnerTurn.id : id,
  );

  const [decisionRow] = await db
    .insert(jevDecisions)
    .values({
      sessionId: session.id,
      objectiveId: objective.id,
      learnerTurnId: learnerTurn.id,
      action: validated.action,
      evidenceTurnIdsJson: finalEvidenceTurnIds,
      reason: validated.reason,
      misconception: validated.misconception,
      evidenceUpdatesJson: validated.evidenceUpdates,
      nextItemId: validated.nextItemId,
      verifierResultJson: verifierResult as unknown as Record<string, unknown>,
      modelId: jevResponse.modelId,
      rawOutputJson: rawData,
      createdAt: clock.now(),
    })
    .returning();

  const [mayTurn] = await db
    .insert(sessionTurns)
    .values({
      sessionId: session.id,
      userId: params.userId,
      role: "may",
      mode: "teach",
      content: mayResponse.content,
      practiceItemId: nextItem?.id ?? activeItem?.id ?? null,
      isFlawedExample: validated.markFlawedExample,
      visualAidJson: validated.attachVisualAid,
      createdAt: clock.now(),
    })
    .returning();

  // Apply evidence updates
  const { evidence: updatedEvidence, firstIndependentTransferEventId } =
    await applyEvidenceUpdates(db, {
      userId: params.userId,
      objectiveId: objective.id,
      rubricVersion: objective.rubricVersion,
      learnerTurnId: learnerTurn.id,
      decisionId: decisionRow.id,
      reason: validated.reason,
      assisted: assistanceRevealed,
      confirmedMisconception:
        validated.misconception === "confirmed"
          ? validated.misconceptionDetail || validated.reason
          : null,
      misconceptionResolved: validated.misconception === "resolved",
      updates: validated.evidenceUpdates,
      clock,
    });

  // Suggest flashcard automatically on confirmed misconception or corrected mistake
  if (validated.misconception === "confirmed" || validated.resolvesFlawedExample) {
    await db.insert(flashcards).values({
      userId: params.userId,
      objectiveId: objective.id,
      front: activeItem?.prompt ?? `Explain ${objective.title}`,
      back: activeItem?.expectedReasoning ?? objective.rubricJson.coreClaim,
      origin: validated.misconception === "confirmed" ? "misconception" : "mistake",
      status: "suggested",
      dueAt: clock.now(),
    });
  }

  // Trigger hooks (7-day delayed check scheduling / completion)
  if (firstIndependentTransferEventId && registeredHooks.onIndependentTransfer) {
    await registeredHooks.onIndependentTransfer({
      userId: params.userId,
      objectiveId: objective.id,
      triggerEvidenceEventId: firstIndependentTransferEventId,
      clock,
    });
  }
  if (
    session.sessionType === "delayed_check" &&
    session.delayedTaskId &&
    registeredHooks.onDelayedCheckCompleted &&
    (validated.action === "record_success" || nextSubstantiveCount >= 2)
  ) {
    await registeredHooks.onDelayedCheckCompleted({
      userId: params.userId,
      delayedTaskId: session.delayedTaskId,
      outcome: updatedEvidence.retentionState,
      clock,
    });
  }

  const allLearnerTurns = [...priorTurns.filter((t) => t.role === "learner"), learnerTurn];
  const summary =
    validated.shouldSummarize || validated.action === "record_success"
      ? buildSessionSummary(allLearnerTurns, validated.reason, updatedEvidence)
      : session.summaryJson;

  const nextFlawedState = validated.markFlawedExample
    ? {
        turnId: mayTurn.id,
        flawSummary: validated.reason,
        flaggedAt: clock.now().toISOString(),
      }
    : validated.resolvesFlawedExample
      ? null
      : session.unresolvedFlawedExampleJson;

  await db
    .update(studySessions)
    .set({
      draftText: "",
      activePracticeItemId: nextItem?.id ?? session.activePracticeItemId,
      substantiveTurnCount: nextSubstantiveCount,
      unproductiveStreak: nextUnproductiveStreak,
      unresolvedFlawedExampleJson: nextFlawedState,
      summaryJson: summary,
      updatedAt: clock.now(),
    })
    .where(eq(studySessions.id, session.id));

  return {
    learnerTurn,
    mayTurn,
    decision: decisionRow,
    evidence: updatedEvidence,
    verifierResult,
    summary,
    idempotentReplay: false,
  };
}

export async function submitExploreQuestion(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    question: string;
    selectedPassageId?: string | null;
    idempotencyKey?: string;
    aiProvider: AiProvider;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const trimmed = params.question.trim();
  if (!trimmed) throw new BadRequestError("Please enter a question for Tutor.");

  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  if (params.idempotencyKey) {
    const existing = await db
      .select()
      .from(sessionTurns)
      .where(
        and(
          eq(sessionTurns.sessionId, session.id),
          eq(sessionTurns.idempotencyKey, params.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      const turns = await db
        .select()
        .from(sessionTurns)
        .where(eq(sessionTurns.sessionId, session.id))
        .orderBy(asc(sessionTurns.createdAt));
      const idx = turns.findIndex((t) => t.id === existing[0].id);
      return {
        learnerTurn: existing[0],
        tutorTurn: turns[idx + 1] ?? turns[turns.length - 1],
        citations: (turns[idx + 1]?.citationsJson ?? []) as CitationRef[],
        idempotentReplay: true,
      };
    }
  }

  const [objective] = await db
    .select()
    .from(objectives)
    .where(eq(objectives.id, session.objectiveId))
    .limit(1);
  if (!objective) throw new NotFoundError("Objective not found");

  const [userRow] = await db.select().from(users).where(eq(users.id, params.userId)).limit(1);

  let relevantPassages: CitationRef[];
  if (registeredHooks.retrievePassages) {
    relevantPassages = await registeredHooks.retrievePassages({
      userId: params.userId,
      objectiveId: objective.id,
      sourceId: objective.sourceId,
      query: trimmed,
      limit: 5,
    });
  } else {
    const fallback = await loadDefaultExcerpts(db, objective.sourceId, 5);
    relevantPassages = fallback.excerpts;
  }

  const selectedPassage = params.selectedPassageId
    ? relevantPassages.find((p) => p.passageId === params.selectedPassageId) ?? null
    : null;

  const tutorPrompt = buildTutorPrompt({
    objectiveTitle: objective.title,
    studyLanguage: userRow?.studyLanguage ?? "en",
    question: trimmed,
    selectedPassage,
    passages: relevantPassages,
  });

  const tutorRes = await params.aiProvider.completeChat({
    role: "tutor",
    messages: [
      { role: "system", content: tutorPrompt.system },
      { role: "user", content: tutorPrompt.user },
    ],
  });

  const [learnerTurn] = await db
    .insert(sessionTurns)
    .values({
      sessionId: session.id,
      userId: params.userId,
      role: "learner",
      mode: "explore",
      content: trimmed,
      idempotencyKey: params.idempotencyKey ?? null,
      createdAt: clock.now(),
    })
    .returning();

  const citedIds = new Set(
    [...tutorRes.content.matchAll(/\[passage:([a-z0-9-]+)\]/gi)].map((m) => m[1]),
  );
  const matchedCitations = relevantPassages.filter((p) => citedIds.has(p.passageId));
  const citations = matchedCitations.length > 0 ? matchedCitations : relevantPassages.slice(0, 2);
  const isGeneratedExample = /generated example:/i.test(tutorRes.content);

  const [tutorTurn] = await db
    .insert(sessionTurns)
    .values({
      sessionId: session.id,
      userId: params.userId,
      role: "tutor",
      mode: "explore",
      content: tutorRes.content,
      citationsJson: citations,
      isGeneratedExample,
      createdAt: clock.now(),
    })
    .returning();

  await db
    .update(studySessions)
    .set({ draftText: "", updatedAt: clock.now() })
    .where(eq(studySessions.id, session.id));

  return {
    learnerTurn,
    tutorTurn,
    citations,
    idempotentReplay: false,
  };
}

export async function submitPracticeAttempt(
  db: ActilyDb,
  params: {
    userId: string;
    sessionId: string;
    practiceItemId: string;
    content: string;
    idempotencyKey?: string;
    aiProvider: AiProvider;
    allowDeterministicMathFallback?: boolean;
    clock?: Clock;
  },
) {
  const clock = params.clock ?? systemClock;
  const trimmed = params.content.trim();
  if (!trimmed) throw new BadRequestError("Please write an answer before submitting.");

  const [session] = await db
    .select()
    .from(studySessions)
    .where(eq(studySessions.id, params.sessionId))
    .limit(1);
  if (!session) throw new NotFoundError("Study session not found");
  assertResourceOwner(params.userId, session.userId, false);

  if (params.idempotencyKey) {
    const existingTurn = await db
      .select()
      .from(sessionTurns)
      .where(
        and(
          eq(sessionTurns.sessionId, session.id),
          eq(sessionTurns.idempotencyKey, params.idempotencyKey),
        ),
      )
      .limit(1);
    if (existingTurn[0]) {
      const [existingDecision] = await db
        .select()
        .from(jevDecisions)
        .where(eq(jevDecisions.learnerTurnId, existingTurn[0].id))
        .limit(1);
      const evidence = await ensureObjectiveEvidence(db, params.userId, session.objectiveId);
      return {
        learnerTurn: existingTurn[0],
        decision: existingDecision ?? null,
        evidence,
        verifierResult: (existingDecision?.verifierResultJson ?? {}) as unknown as VerifierResult,
        deterministicFallback: false,
        idempotentReplay: true,
      };
    }
  }

  const [objective] = await db
    .select()
    .from(objectives)
    .where(eq(objectives.id, session.objectiveId))
    .limit(1);
  if (!objective) throw new NotFoundError("Objective not found");

  const [item] = await db
    .select()
    .from(practiceItems)
    .where(eq(practiceItems.id, params.practiceItemId))
    .limit(1);
  if (!item || item.objectiveId !== objective.id) {
    throw new NotFoundError("Practice item not found for this objective.");
  }
  if (item.isReservedForDelayed && session.sessionType !== "delayed_check") {
    throw new BadRequestError(
      "This item is reserved for a delayed application check and cannot be attempted in normal practice.",
      "RESERVED_DELAYED_ITEM",
    );
  }

  const evidence = await ensureObjectiveEvidence(db, params.userId, objective.id);
  const existingExposure = await db
    .select()
    .from(itemExposures)
    .where(
      and(
        eq(itemExposures.userId, params.userId),
        eq(itemExposures.practiceItemId, item.id),
        eq(itemExposures.sessionId, session.id),
      ),
    )
    .limit(1);
  const assisted = Boolean(existingExposure[0]?.assisted || existingExposure[0]?.solutionRevealed);

  const { excerpts, hasNeedsReview } = await loadDefaultExcerpts(db, objective.sourceId, 3);
  const isUnverifiedItem = item.validationStatus !== "verified";

  const verifierResult = runVerifier({
    domain: objective.domain,
    rubric: objective.rubricJson,
    verifierSpec: (item.verifierSpecJson ?? {}) as Record<string, unknown>,
    learnerText: trimmed,
    hasUnverifiedSource: hasNeedsReview || isUnverifiedItem,
  });

  const syntheticId = "pending-practice-turn";
  const jevPrompt = buildJevPrompt({
    objectiveId: objective.id,
    objectiveTitle: objective.title,
    rubric: objective.rubricJson,
    excerpts,
    learnerTurns: [{ id: syntheticId, content: trimmed, assisted }],
    mayTurns: [{ id: item.id, content: item.prompt, isFlawedExample: false }],
    priorEvidence: {
      recall: evidence.recallState,
      explanation: evidence.explanationState,
      transfer: evidence.transferState,
      retention: evidence.retentionState,
      confirmedMisconception: evidence.confirmedMisconception,
    },
    assistanceRevealedOnCurrentItem: assisted,
    verifierResult,
    substantiveTurnsUsed: session.substantiveTurnCount,
    maxSubstantiveTurns: 6,
    candidateNextItems: [],
  });

  let jevResponse: { data: Record<string, unknown>; modelId: string } | null = null;
  try {
    jevResponse = await params.aiProvider.completeJson<Record<string, unknown>>({
      role: "jev",
      messages: [
        { role: "system", content: jevPrompt.system },
        { role: "user", content: jevPrompt.user },
      ],
    });
  } catch (err) {
    if (
      err instanceof AiProviderUnavailableError &&
      params.allowDeterministicMathFallback &&
      objective.domain === "math_fractions"
    ) {
      // Explicit deterministic-only math fallback during OpenRouter outage: records deferred attempt without fabricating Jev prose
      const [learnerTurn] = await db
        .insert(sessionTurns)
        .values({
          sessionId: session.id,
          userId: params.userId,
          role: "learner",
          mode: "practice",
          content: trimmed,
          practiceItemId: item.id,
          assistanceRevealed: assisted,
          idempotencyKey: params.idempotencyKey ?? null,
          createdAt: clock.now(),
        })
        .returning();

      const { evidence: updatedEv } = await applyEvidenceUpdates(db, {
        userId: params.userId,
        objectiveId: objective.id,
        rubricVersion: objective.rubricVersion,
        learnerTurnId: learnerTurn.id,
        decisionId: null,
        reason:
          "AI tutor unavailable — deterministic math check only; reasoning review queued until AI reconnects.",
        assisted,
        updates: [
          {
            dimension: item.itemType === "transfer" ? "transfer" : "explanation",
            newState: evidence.transferState,
            deferred: true,
          },
        ],
        clock,
      });

      return {
        learnerTurn,
        decision: null,
        evidence: updatedEv,
        verifierResult,
        deterministicFallback: true,
        idempotentReplay: false,
      };
    }
    throw err;
  }

  const [learnerTurn] = await db
    .insert(sessionTurns)
    .values({
      sessionId: session.id,
      userId: params.userId,
      role: "learner",
      mode: "practice",
      content: trimmed,
      practiceItemId: item.id,
      assistanceRevealed: assisted,
      idempotencyKey: params.idempotencyKey ?? null,
      createdAt: clock.now(),
    })
    .returning();

  const rawData = { ...jevResponse.data };
  if (Array.isArray(rawData.evidenceTurnIds)) {
    rawData.evidenceTurnIds = rawData.evidenceTurnIds.map((id) =>
      id === syntheticId ? learnerTurn.id : id,
    );
  }

  const validated = validateAndNormalizeJevDecision(rawData, {
    objectiveId: objective.id,
    validLearnerTurnIds: new Set([learnerTurn.id]),
    allowedNextItemIds: new Set(),
    assistanceRevealed: assisted,
    priorMisconceptionUnconfirmed: false,
    verifierResult,
    priorEvidence: evidence,
    substantiveTurnCount: session.substantiveTurnCount + 1,
    unproductiveStreak: session.unproductiveStreak,
  });

  // Unverified items are strictly excluded from independent assessment
  if (isUnverifiedItem) {
    validated.evidenceUpdates = [];
  } else if (session.sessionType === "delayed_check" && verifierResult.reasoningStatus === "complete") {
    validated.evidenceUpdates = [
      { dimension: "retention", newState: assisted ? "with_help" : "independent" },
    ];
  } else if (
    item.itemType === "transfer" &&
    verifierResult.reasoningStatus === "complete" &&
    !validated.evidenceUpdates.some((u) => u.dimension === "transfer")
  ) {
    validated.evidenceUpdates.push({
      dimension: "transfer",
      newState: assisted ? "with_help" : "independent",
    });
  }

  const [decisionRow] = await db
    .insert(jevDecisions)
    .values({
      sessionId: session.id,
      objectiveId: objective.id,
      learnerTurnId: learnerTurn.id,
      action: validated.action,
      evidenceTurnIdsJson: validated.evidenceTurnIds,
      reason: validated.reason,
      misconception: validated.misconception,
      evidenceUpdatesJson: validated.evidenceUpdates,
      nextItemId: null,
      verifierResultJson: verifierResult as unknown as Record<string, unknown>,
      modelId: jevResponse.modelId,
      rawOutputJson: rawData,
      createdAt: clock.now(),
    })
    .returning();

  // Upsert exposure outcome
  if (existingExposure[0]) {
    await db
      .update(itemExposures)
      .set({
        outcome: validated.action,
        assisted,
      })
      .where(eq(itemExposures.id, existingExposure[0].id));
  } else {
    await db.insert(itemExposures).values({
      userId: params.userId,
      practiceItemId: item.id,
      sessionId: session.id,
      assisted,
      solutionRevealed: false,
      outcome: validated.action,
      idempotencyKey: params.idempotencyKey ?? null,
    });
  }

  const { evidence: updatedEvidence, firstIndependentTransferEventId } =
    await applyEvidenceUpdates(db, {
      userId: params.userId,
      objectiveId: objective.id,
      rubricVersion: objective.rubricVersion,
      learnerTurnId: learnerTurn.id,
      decisionId: decisionRow.id,
      reason: validated.reason,
      assisted,
      confirmedMisconception:
        validated.misconception === "confirmed"
          ? validated.misconceptionDetail || validated.reason
          : null,
      misconceptionResolved: validated.misconception === "resolved",
      updates: validated.evidenceUpdates,
      clock,
    });

  if (registeredHooks.onPracticeAttemptRecorded) {
    await registeredHooks.onPracticeAttemptRecorded({
      userId: params.userId,
      objectiveId: objective.id,
    });
  }
  if (firstIndependentTransferEventId && registeredHooks.onIndependentTransfer) {
    await registeredHooks.onIndependentTransfer({
      userId: params.userId,
      objectiveId: objective.id,
      triggerEvidenceEventId: firstIndependentTransferEventId,
      clock,
    });
  }
  const nextSubstantiveCount = session.substantiveTurnCount + 1;
  if (
    session.sessionType === "delayed_check" &&
    session.delayedTaskId &&
    registeredHooks.onDelayedCheckCompleted &&
    (validated.action === "record_success" || nextSubstantiveCount >= 2)
  ) {
    await registeredHooks.onDelayedCheckCompleted({
      userId: params.userId,
      delayedTaskId: session.delayedTaskId,
      outcome: updatedEvidence.retentionState,
      clock,
    });
  }

  await db
    .update(studySessions)
    .set({
      draftText: "",
      substantiveTurnCount: nextSubstantiveCount,
      updatedAt: clock.now(),
    })
    .where(eq(studySessions.id, session.id));

  return {
    learnerTurn,
    decision: decisionRow,
    evidence: updatedEvidence,
    verifierResult,
    deterministicFallback: false,
    idempotentReplay: false,
  };
}

export async function getTodayRecommendation(
  db: ActilyDb,
  userId: string,
  clock: Clock = systemClock,
) {
  const now = clock.now();
  const [starterObjs, userCollections, lastSessions, dueDelayed, dueCards, userEvidence] =
    await Promise.all([
      db
        .select()
        .from(objectives)
        .where(or(eq(objectives.ownerId, userId), isNull(objectives.ownerId)))
        .orderBy(asc(objectives.createdAt)),
      db
        .select()
        .from(collections)
        .where(or(eq(collections.isStarter, true), eq(collections.ownerId, userId)))
        .orderBy(desc(collections.isStarter), desc(collections.createdAt)),
      db
        .select()
        .from(studySessions)
        .where(eq(studySessions.userId, userId))
        .orderBy(desc(studySessions.updatedAt))
        .limit(1),
      db
        .select()
        .from(delayedTasks)
        .where(
          and(
            eq(delayedTasks.userId, userId),
            or(eq(delayedTasks.status, "scheduled"), eq(delayedTasks.status, "due")),
            lte(delayedTasks.scheduledFor, now),
          ),
        ),
      db
        .select()
        .from(flashcards)
        .where(
          and(
            eq(flashcards.userId, userId),
            eq(flashcards.status, "accepted"),
            lte(flashcards.dueAt, now),
          ),
        ),
      db
        .select()
        .from(objectiveEvidence)
        .where(eq(objectiveEvidence.userId, userId)),
    ]);

  // Filter objectives strictly to starter or owned by userId
  const accessibleObjectives = starterObjs.filter(
    (o) => o.ownerId === null || o.ownerId === userId,
  );
  const evidenceByObj = new Map(userEvidence.map((e) => [e.objectiveId, e]));

  let recommendation: {
    type: "delayed_check" | "resume_session" | "review_cards" | "start_objective";
    title: string;
    href: string;
    demonstrated: string;
    uncertain: string;
    reason: string;
    objectiveId?: string;
  };

  if (dueDelayed.length > 0) {
    const obj = accessibleObjectives.find((o) => o.id === dueDelayed[0].objectiveId);
    recommendation = {
      type: "delayed_check",
      title: `Delayed check: ${obj?.title ?? "Concept retention"}`,
      href: "/review",
      demonstrated: "You solved an unseen application independently earlier.",
      uncertain: "Whether you can still transfer this idea independently after the delay.",
      reason:
        "Complete this unseen delayed check before related flashcards so nothing gives away the answer.",
      objectiveId: obj?.id,
    };
  } else if (lastSessions[0] && lastSessions[0].status !== "completed") {
    const obj = accessibleObjectives.find((o) => o.id === lastSessions[0].objectiveId);
    const ev = obj ? evidenceByObj.get(obj.id) : undefined;
    recommendation = {
      type: "resume_session",
      title: `Continue ${obj?.title ?? "your session"}`,
      href: `/study/${obj?.slug ?? lastSessions[0].objectiveId}`,
      demonstrated:
        ev?.explanationState === "independent"
          ? "Independent explanation recorded."
          : "You started exploring and explaining this objective.",
      uncertain:
        ev?.transferState === "independent"
          ? "Ready to check long-term retention."
          : "Transfer to an unseen case has not been verified independently yet.",
      reason: "Resuming keeps your draft, conversation history, and active objective intact.",
      objectiveId: obj?.id,
    };
  } else if (dueCards.length > 0) {
    recommendation = {
      type: "review_cards",
      title: `Review ${dueCards.length} due flashcard${dueCards.length === 1 ? "" : "s"}`,
      href: "/review",
      demonstrated: "You have saved recall cards from earlier study sessions.",
      uncertain: "Memory strength decays over time without active recall.",
      reason: "FSRS scheduled these cards right before recall probability drops below 90%.",
    };
  } else {
    const starter =
      accessibleObjectives.find((o) => o.slug === "compare-fractions") ??
      accessibleObjectives[0];
    recommendation = {
      type: "start_objective",
      title: starter ? `Start: ${starter.title}` : "Choose a topic to learn",
      href: starter ? `/study/${starter.slug}` : "/library",
      demonstrated: "No prior evidence yet—fresh starting point.",
      uncertain: "How you explain the rule and apply it to contrasting cases.",
      reason:
        "Teaching May in your own words reveals hidden boundary conditions faster than passive reading.",
      objectiveId: starter?.id,
    };
  }

  return {
    recommendation,
    lastSession: lastSessions[0] ?? null,
    dueCounts: {
      delayedTasks: dueDelayed.length,
      flashcards: dueCards.length,
    },
    starterObjectives: accessibleObjectives.filter((o) => o.ownerId === null),
    collections: userCollections,
  };
}
