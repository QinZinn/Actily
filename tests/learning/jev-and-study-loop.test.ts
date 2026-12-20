import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedStarterUnits } from "@/server/db/seed";
import { createGuestUser } from "@/server/auth/service";
import {
  evidenceEvents,
  jevDecisions,
  objectiveEvidence,
  objectives,
  practiceItems,
  sessionTurns,
  studySessions,
} from "@/server/db/schema";
import { AiProviderUnavailableError } from "@/server/ai/errors";
import type { AiProvider } from "@/server/ai/provider";
import {
  revealAssistance,
  saveSessionDraft,
  startOrResumeStudySession,
  submitExploreQuestion,
  submitPracticeAttempt,
  submitTeachTurn,
  updateSessionStatus,
} from "@/server/learning/study-service";
import { validateAndNormalizeJevDecision } from "@/server/learning/jev-engine";

function makeMockAiProvider(
  jevOverride?: (parsedUser: Record<string, unknown>) => Record<string, unknown>,
  mayOverride?: (parsedUser: Record<string, unknown>) => string,
): AiProvider {
  return {
    async completeChat(req) {
      if (req.role === "may") {
        const parsed = JSON.parse(String(req.messages[1].content)) as Record<string, unknown>;
        if (mayOverride) {
          return { content: mayOverride(parsed), modelId: "test/may" };
        }
        const decision = parsed.jevDecision as { action: string; reason: string };
        if (decision.action === "clarify") {
          return {
            content:
              "If I use the smaller denominator every time, I'd pick 1/3 over 3/5. Is that what you meant?",
            modelId: "test/may",
          };
        }
        if (decision.action === "offer_transfer") {
          return {
            content: `That makes sense! Try applying your reasoning to a new problem: ${parsed.nextItemPrompt ?? "3/4 vs 5/6"}`,
            modelId: "test/may",
          };
        }
        if (decision.action === "check_calculation") {
          return {
            content:
              "Your common-denominator method makes sense—could you double-check the multiplication for 2/7?",
            modelId: "test/may",
          };
        }
        if (decision.action === "address_misconception") {
          return {
            content:
              "Look at the equal-length bars for 1/3 and 3/5: three fifths covers more than one third. Why didn't smaller denominator work here?",
            modelId: "test/may",
          };
        }
        return { content: `Thanks! ${decision.reason}`, modelId: "test/may" };
      }

      if (req.role === "tutor") {
        return {
          content: "Based on the source [passage:p-1], denominators determine piece size.",
          modelId: "test/tutor",
        };
      }

      return { content: "ok", modelId: "test/generic" };
    },
    async completeJson<T>(req: Parameters<AiProvider["completeJson"]>[0]) {
      const parsed = JSON.parse(String(req.messages[1].content)) as Record<string, unknown>;
      if (jevOverride) {
        const data = jevOverride(parsed) as T;
        return { data, modelId: "test/jev", rawText: JSON.stringify(data) };
      }
      const learnerTurns = parsed.learnerTurns as Array<{ id: string; content: string }>;
      const latestTurn = learnerTurns[learnerTurns.length - 1];
      const verifier = parsed.verifierResult as {
        reasoningStatus: string;
        answerCorrect: boolean | null;
      };
      const candidates = parsed.candidateNextItems as Array<{ id: string; itemType: string }>;
      const transferCandidate = candidates.find((c) => c.itemType === "transfer") ?? candidates[0] ?? null;

      let data: Record<string, unknown>;
      if (verifier.reasoningStatus === "incomplete_rule") {
        // Deliberately try returning confirmed to prove server downgrades ambiguous turn 1 to unconfirmed
        data = {
          action: "clarify",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latestTurn.id],
          reason: "The answer is correct, but the rule's scope is unclear.",
          misconception: "confirmed",
          misconceptionDetail: "smaller denominator always larger",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (verifier.reasoningStatus === "arithmetic_slip") {
        data = {
          action: "check_calculation",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latestTurn.id],
          reason: "Your common-denominator method is valid, but check the arithmetic.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (
        verifier.reasoningStatus === "invalid_rule_applied" ||
        verifier.reasoningStatus === "unsupported_claim"
      ) {
        data = {
          action: "address_misconception",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latestTurn.id],
          reason: "The invalid rule was applied to a contrasting case.",
          misconception: "confirmed",
          misconceptionDetail: "smaller-denominator-always-larger",
          evidenceUpdates: [],
          nextItemId: null,
        };
      } else if (verifier.reasoningStatus === "complete") {
        data = {
          action: "offer_transfer",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latestTurn.id],
          reason: "Complete explanation with valid rationale.",
          misconception: "resolved",
          evidenceUpdates: [{ dimension: "explanation", newState: "independent" }],
          nextItemId: transferCandidate?.id ?? null,
        };
      } else {
        data = {
          action: "clarify",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [latestTurn.id],
          reason: "Please explain how you decided.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: null,
        };
      }
      return { data: data as T, modelId: "test/jev", rawText: JSON.stringify(data) };
    },
    async createEmbedding() {
      return null;
    },
    async extractOcrFromPdfPage() {
      return null;
    },
  };
}

describe("Task 4: Jev decision engine, May/Tutor orchestration, and Study API invariants", () => {
  it("routes two correct answers with different explanations to different follow-ups and never confirms misconception on ambiguous turn 1", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const userA = await createGuestUser(db);
      const userB = await createGuestUser(db);
      const [fractionsObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "compare-fractions"));

      const ai = makeMockAiProvider();

      // Learner A gives incomplete rule -> clarify + unconfirmed (server downgrades raw confirmed)
      const sessionA = await startOrResumeStudySession(db, {
        userId: userA.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
      });
      const resA = await submitTeachTurn(db, {
        userId: userA.id,
        sessionId: sessionA.session.id,
        content: "2/5 because 5 is smaller than 7.",
        idempotencyKey: "turn-a-1",
        aiProvider: ai,
      });
      expect(resA.decision.action).toBe("clarify");
      expect(resA.decision.misconception).toBe("unconfirmed");
      expect(resA.mayTurn.isFlawedExample).toBe(true);

      // Learner B gives complete explanation initially -> skips clarification and offers transfer
      const sessionB = await startOrResumeStudySession(db, {
        userId: userB.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
      });
      const resB = await submitTeachTurn(db, {
        userId: userB.id,
        sessionId: sessionB.session.id,
        content:
          "2/5 is larger because both have the same numerator 2, and fifths are larger pieces than sevenths.",
        idempotencyKey: "turn-b-1",
        aiProvider: ai,
      });
      expect(resB.decision.action).toBe("offer_transfer");
      expect(resB.evidence.explanationState).toBe("independent");
    } finally {
      await close();
    }
  });

  it("handles learner correcting May, arithmetic slip, visual bar aid on confirmed misconception, and Correlation vs. causation", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const user = await createGuestUser(db);
      const allObjs = await db.select().from(objectives);
      const fractionsObj = allObjs.find((o) => o.slug === "compare-fractions")!;
      const corrObj = allObjs.find((o) => o.slug === "correlation-vs-causation")!;
      const ai = makeMockAiProvider();

      // 1. Ambiguous turn 1 -> May proposes flawed 1/3 > 3/5 -> Learner corrects May
      const s1 = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
      });
      await submitTeachTurn(db, {
        userId: user.id,
        sessionId: s1.session.id,
        content: "2/5 because 5 is smaller than 7.",
        idempotencyKey: "c-1",
        aiProvider: ai,
      });
      const [afterFlaw] = await db
        .select()
        .from(studySessions)
        .where(eq(studySessions.id, s1.session.id));
      expect(afterFlaw.unresolvedFlawedExampleJson).not.toBeNull();

      // Learner corrects May with complete reasoning -> resolves flawed example
      const corrected = await submitTeachTurn(db, {
        userId: user.id,
        sessionId: s1.session.id,
        content:
          "No, that only works when positive numerators are equal! For 2/5 vs 2/7 both have the same numerator 2 and fifths are larger pieces than sevenths.",
        idempotencyKey: "c-2",
        aiProvider: ai,
      });
      expect(corrected.decision.action).toBe("offer_transfer");
      const [afterCorrection] = await db
        .select()
        .from(studySessions)
        .where(eq(studySessions.id, s1.session.id));
      expect(afterCorrection.unresolvedFlawedExampleJson).toBeNull();

      // 2. Arithmetic slip -> check_calculation
      const s2 = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
        forceNew: true,
      });
      const slipRes = await submitTeachTurn(db, {
        userId: user.id,
        sessionId: s2.session.id,
        content: "Using common denominator 35: 2/5 = 14/35 and 2/7 = 16/35, so 2/7 is larger.",
        idempotencyKey: "slip-1",
        aiProvider: ai,
      });
      expect(slipRes.decision.action).toBe("check_calculation");

      // 3. Confirmed misconception attaches visual fraction bars
      const [practiceBarItem] = await db
        .select()
        .from(practiceItems)
        .where(eq(practiceItems.objectiveId, fractionsObj.id));
      expect(practiceBarItem).toBeDefined();

      const s3 = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
        forceNew: true,
      });
      await submitTeachTurn(db, {
        userId: user.id,
        sessionId: s3.session.id,
        content: "2/5 because 5 is smaller than 7.",
        idempotencyKey: "misc-1",
        aiProvider: ai,
      });
      const confirmedRes = await submitTeachTurn(db, {
        userId: user.id,
        sessionId: s3.session.id,
        content: "Yes, 1/3 is bigger than 3/5 because 3 is smaller than 5.",
        idempotencyKey: "misc-2",
        aiProvider: ai,
      });
      expect(confirmedRes.decision.misconception).toBe("confirmed");
      expect(confirmedRes.mayTurn.visualAidJson?.type).toBe("fraction_bars");

      // 4. Correlation vs. causation works without math verifier
      const sCorr = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: corrObj.id,
        mode: "teach",
      });
      const corrUnsupported = await submitTeachTurn(db, {
        userId: user.id,
        sessionId: sCorr.session.id,
        content: "Yes, eating ice cream causes sunburns because it weakens skin.",
        idempotencyKey: "corr-1",
        aiProvider: ai,
      });
      expect(corrUnsupported.decision.action).toBe("address_misconception");

      const corrGood = await submitTeachTurn(db, {
        userId: user.id,
        sessionId: sCorr.session.id,
        content:
          "No, sunny hot summer weather is a common cause that drives both ice cream sales and sunburns.",
        idempotencyKey: "corr-2",
        aiProvider: ai,
      });
      expect(corrGood.decision.action).toBe("offer_transfer");
    } finally {
      await close();
    }
  });

  it("caps evidence at With help after hint reveal, upgrades on fresh unseen attempt, and enforces idempotency", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const user = await createGuestUser(db);
      const [fractionsObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "compare-fractions"));
      const items = await db
        .select()
        .from(practiceItems)
        .where(eq(practiceItems.objectiveId, fractionsObj.id));
      const transferItems = items.filter((i) => i.itemType === "transfer" && !i.isReservedForDelayed);
      expect(transferItems.length).toBeGreaterThanOrEqual(2);

      const ai = makeMockAiProvider((parsed) => {
        const turns = parsed.learnerTurns as Array<{ id: string }>;
        return {
          action: "record_success",
          objectiveId: parsed.objectiveId,
          evidenceTurnIds: [turns[turns.length - 1].id],
          reason: "Correct justification on transfer problem.",
          misconception: "none",
          evidenceUpdates: [{ dimension: "transfer", newState: "independent" }],
          nextItemId: null,
        };
      });

      const session = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "practice",
      });

      // Open hint on transfer item 1
      await revealAssistance(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[0].id,
      });

      // Submit item 1 (idempotency test too!)
      const assistedAttempt = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[0].id,
        content: "5/6 is larger because 3/4 = 9/12 and 5/6 = 10/12.",
        idempotencyKey: "practice-1",
        aiProvider: ai,
      });
      // Server caps transfer at with_help despite Jev requesting independent!
      expect(assistedAttempt.evidence.transferState).toBe("with_help");

      // Retrying exact same idempotencyKey returns cached result without duplicating turns/events
      const retryAttempt = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[0].id,
        content: "5/6 is larger because 3/4 = 9/12 and 5/6 = 10/12.",
        idempotencyKey: "practice-1",
        aiProvider: ai,
      });
      expect(retryAttempt.learnerTurn.id).toBe(assistedAttempt.learnerTurn.id);

      const eventsAfterRetry = await db
        .select()
        .from(evidenceEvents)
        .where(eq(evidenceEvents.userId, user.id));
      expect(eventsAfterRetry).toHaveLength(1);

      // Fresh unseen transfer item 2 without hint upgrades transfer -> independent
      const independentAttempt = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItems[1].id,
        content: "5/8 is larger because 5/8 = 15/24 and 7/12 = 14/24.",
        idempotencyKey: "practice-2",
        aiProvider: ai,
      });
      expect(independentAttempt.evidence.transferState).toBe("independent");
    } finally {
      await close();
    }
  });

  it("preserves draft and returns explicit outage / deterministic math fallback when OpenRouter is unavailable", async () => {
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const user = await createGuestUser(db);
      const [fractionsObj] = await db
        .select()
        .from(objectives)
        .where(eq(objectives.slug, "compare-fractions"));
      const items = await db
        .select()
        .from(practiceItems)
        .where(eq(practiceItems.objectiveId, fractionsObj.id));
      const transferItem = items.find((i) => i.itemType === "transfer" && !i.isReservedForDelayed)!;

      const brokenAi: AiProvider = {
        async completeChat() {
          throw new AiProviderUnavailableError("OpenRouter unreachable");
        },
        async completeJson() {
          throw new AiProviderUnavailableError("OpenRouter unreachable");
        },
        async createEmbedding() {
          return null;
        },
        async extractOcrFromPdfPage() {
          return null;
        },
      };

      const session = await startOrResumeStudySession(db, {
        userId: user.id,
        objectiveId: fractionsObj.id,
        mode: "teach",
      });
      await saveSessionDraft(db, {
        userId: user.id,
        sessionId: session.session.id,
        draftText: "My carefully typed explanation",
      });

      await expect(
        submitTeachTurn(db, {
          userId: user.id,
          sessionId: session.session.id,
          content: "My carefully typed explanation",
          idempotencyKey: "outage-1",
          aiProvider: brokenAi,
        }),
      ).rejects.toThrow(AiProviderUnavailableError);

      // Draft is preserved and no fake May turn was inserted
      const [reloaded] = await db
        .select()
        .from(studySessions)
        .where(eq(studySessions.id, session.session.id));
      expect(reloaded.draftText).toBe("My carefully typed explanation");

      const turns = await db
        .select()
        .from(sessionTurns)
        .where(eq(sessionTurns.sessionId, session.session.id));
      expect(turns.filter((t) => t.role === "may")).toHaveLength(1); // Only initial seed prompt

      // Deterministic math fallback for Practice on fractions when explicitly allowed
      const fallback = await submitPracticeAttempt(db, {
        userId: user.id,
        sessionId: session.session.id,
        practiceItemId: transferItem.id,
        content: "5/6 is larger because 3/4 = 9/12 and 5/6 = 10/12.",
        idempotencyKey: "outage-math-1",
        aiProvider: brokenAi,
        allowDeterministicMathFallback: true,
      });
      expect(fallback.deterministicFallback).toBe(true);
      expect(fallback.verifierResult.answerCorrect).toBe(true);

      // Pause/exit honored immediately without penalty
      const paused = await updateSessionStatus(db, {
        userId: user.id,
        sessionId: session.session.id,
        status: "paused",
      });
      expect(paused.status).toBe("paused");

      // Validate Jev decision rejects May's turn IDs in evidenceTurnIds
      const validated = validateAndNormalizeJevDecision(
        {
          action: "clarify",
          objectiveId: fractionsObj.id,
          evidenceTurnIds: ["may-turn-id", "learner-turn-id"],
          reason: "Clarify scope.",
          misconception: "none",
          evidenceUpdates: [],
          nextItemId: "disallowed-item",
        },
        {
          objectiveId: fractionsObj.id,
          validLearnerTurnIds: new Set(["learner-turn-id"]),
          allowedNextItemIds: new Set(["allowed-item"]),
          assistanceRevealed: false,
          priorMisconceptionUnconfirmed: false,
          verifierResult: {
            domain: "math_fractions",
            answerCorrect: true,
            reasoningStatus: "incomplete_rule",
            validReasoningPreserved: true,
            shouldDefer: false,
            detectedConcepts: [],
            notes: "",
          },
          priorEvidence: {
            recallState: "not_attempted",
            explanationState: "not_attempted",
            transferState: "not_attempted",
            retentionState: "not_attempted",
          },
          substantiveTurnCount: 1,
          unproductiveStreak: 0,
        },
      );
      expect(validated.evidenceTurnIds).toEqual(["learner-turn-id"]);
      expect(validated.nextItemId).toBeNull();
    } finally {
      await close();
    }
  });
});
