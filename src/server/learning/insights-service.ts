import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import {
  delayedTasks,
  evidenceEvents,
  jevDecisions,
  objectiveEvidence,
  objectives,
  sessionTurns,
  studySessions,
} from "@/server/db/schema";
import { assertResourceOwner, BadRequestError, NotFoundError } from "@/server/auth/guards";
import {
  ensureObjectiveEvidence,
  startOrResumeStudySession,
} from "./study-service";

export async function getInsightsDashboard(db: ActilyDb, userId: string) {
  const [accessibleObjs, evRows, eventRows, turnRows, sessionRows, delayedRows] =
    await Promise.all([
      db
        .select()
        .from(objectives)
        .where(or(isNull(objectives.ownerId), eq(objectives.ownerId, userId)))
        .orderBy(asc(objectives.createdAt)),
      db
        .select()
        .from(objectiveEvidence)
        .where(eq(objectiveEvidence.userId, userId)),
      db
        .select()
        .from(evidenceEvents)
        .where(eq(evidenceEvents.userId, userId))
        .orderBy(desc(evidenceEvents.createdAt)),
      db
        .select()
        .from(sessionTurns)
        .where(and(eq(sessionTurns.userId, userId), eq(sessionTurns.role, "learner")))
        .orderBy(asc(sessionTurns.createdAt)),
      db
        .select()
        .from(studySessions)
        .where(eq(studySessions.userId, userId))
        .orderBy(desc(studySessions.updatedAt)),
      db
        .select()
        .from(delayedTasks)
        .where(eq(delayedTasks.userId, userId))
        .orderBy(asc(delayedTasks.scheduledFor)),
    ]);

  const decisionIds = [
    ...new Set(
      eventRows
        .map((e) => e.decisionId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const decisionRows =
    decisionIds.length > 0
      ? await db
          .select()
          .from(jevDecisions)
          .where(inArray(jevDecisions.id, decisionIds))
      : [];

  const evByObj = new Map(evRows.map((e) => [e.objectiveId, e]));
  const objById = new Map(accessibleObjs.map((o) => [o.id, o]));
  const turnById = new Map(turnRows.map((t) => [t.id, t]));
  const decisionById = new Map(decisionRows.map((d) => [d.id, d]));

  const objectiveMap = accessibleObjs.map((obj) => {
    const ev = evByObj.get(obj.id);
    const objSessions = sessionRows.filter((s) => s.objectiveId === obj.id);
    const objLearnerTurns = turnRows.filter((t) =>
      objSessions.some((s) => s.id === t.sessionId),
    );
    const originalExplanation = objLearnerTurns[0]?.content ?? null;
    const revisedExplanation =
      objLearnerTurns.length > 1
        ? objLearnerTurns[objLearnerTurns.length - 1].content
        : null;

    const readyToMoveOn =
      ev?.explanationState === "independent" &&
      ev?.transferState === "independent" &&
      (!ev.confirmedMisconception || ev.misconceptionRetested);

    let suggestedNextStep = "Start by teaching May how this concept works in your own words.";
    if (ev?.confirmedMisconception && !ev.misconceptionRetested) {
      suggestedNextStep = `Retest misconception (${ev.confirmedMisconception}) on a contrasting case.`;
    } else if (ev?.explanationState === "independent" && ev.transferState !== "independent") {
      suggestedNextStep = "Test your explanation on an unseen transfer problem in Practice.";
    } else if (readyToMoveOn) {
      const pendingDelayed = delayedRows.find(
        (d) => d.objectiveId === obj.id && d.status !== "completed",
      );
      suggestedNextStep = pendingDelayed
        ? `Ready to move on! Delayed check scheduled for ${pendingDelayed.scheduledFor.toISOString()}.`
        : "Explanation and transfer are independently supported—ready to move on or keep practicing.";
    } else if (ev?.explanationState === "with_help") {
      suggestedNextStep = "Try explaining a fresh case without hints to reach Independent evidence.";
    }

    return {
      id: obj.id,
      slug: obj.slug,
      title: obj.title,
      description: obj.description,
      domain: obj.domain,
      prerequisiteIds: obj.prerequisiteIdsJson,
      evidence: {
        recall: ev?.recallState ?? "not_attempted",
        explanation: ev?.explanationState ?? "not_attempted",
        transfer: ev?.transferState ?? "not_attempted",
        retention: ev?.retentionState ?? "not_attempted",
        hasDeferredAttempt: ev?.hasDeferredAttempt ?? false,
        confirmedMisconception: ev?.confirmedMisconception ?? null,
        misconceptionRetested: ev?.misconceptionRetested ?? false,
      },
      originalExplanation,
      revisedExplanation,
      readyToMoveOn,
      suggestedNextStep,
    };
  });

  const timeline = eventRows.map((evt) => {
    const turn = evt.sourceTurnId ? turnById.get(evt.sourceTurnId) : undefined;
    const decision = evt.decisionId ? decisionById.get(evt.decisionId) : undefined;
    return {
      id: evt.id,
      objectiveId: evt.objectiveId,
      objectiveTitle: objById.get(evt.objectiveId)?.title ?? "Study objective",
      dimension: evt.dimension,
      previousState: evt.previousState,
      newState: evt.newState,
      assisted: evt.assisted,
      deferred: evt.deferred,
      disputed: evt.disputed,
      disputeNote: evt.disputeNote,
      reason: evt.reason ?? decision?.reason ?? null,
      modelId: decision?.modelId ?? null,
      rubricVersion: evt.rubricVersion,
      learnerResponse: turn?.content ?? null,
      createdAt: evt.createdAt,
    };
  });

  return {
    objectives: objectiveMap,
    timeline,
  };
}

export async function disputeEvidenceEvent(
  db: ActilyDb,
  params: {
    userId: string;
    eventId: string;
    note: string;
  },
) {
  const note = params.note.trim();
  if (!note) throw new BadRequestError("Please explain what was misunderstood before disputing.");

  const [event] = await db
    .select()
    .from(evidenceEvents)
    .where(eq(evidenceEvents.id, params.eventId))
    .limit(1);
  if (!event) throw new NotFoundError("Evidence event not found");
  assertResourceOwner(params.userId, event.userId, false);

  const [updatedEvent] = await db
    .update(evidenceEvents)
    .set({
      disputed: true,
      disputeNote: note,
    })
    .where(eq(evidenceEvents.id, event.id))
    .returning();

  // Reopen the disputed dimension to needs_recheck while preserving history
  const ev = await ensureObjectiveEvidence(db, params.userId, event.objectiveId);
  const colKey = `${event.dimension}State` as
    | "recallState"
    | "explanationState"
    | "transferState"
    | "retentionState";

  await db
    .update(objectiveEvidence)
    .set({
      [colKey]: "needs_recheck",
      updatedAt: new Date(),
    })
    .where(eq(objectiveEvidence.id, ev.id));

  const retrySession = await startOrResumeStudySession(db, {
    userId: params.userId,
    objectiveId: event.objectiveId,
    mode: event.dimension === "transfer" ? "practice" : "teach",
    forceNew: true,
  });

  return {
    event: updatedEvent,
    retrySession,
  };
}
