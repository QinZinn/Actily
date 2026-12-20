import type {
  CitationRef,
  EvidenceDimension,
  EvidenceState,
  FsrsRating,
  JevAction,
  MisconceptionStatus,
  ObjectiveDomain,
  SessionStatus,
  SessionSummaryPayload,
  SourceStatus,
  StudyMode,
  VisualAidPayload,
} from "@/lib/types/domain";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
  }

  get isAiUnavailable(): boolean {
    return this.status === 503 || this.code === "AI_UNAVAILABLE";
  }
}

export function createIdempotencyKey(prefix = "req"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  idempotencyKey?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (idempotencyKey) {
    headers.set("Idempotency-Key", idempotencyKey);
  }
  const response = await fetch(url, {
    ...init,
    headers,
    credentials: "same-origin",
  });

  const contentType = response.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => ({}))
    : {};

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      String((data as { code?: string }).code ?? "REQUEST_FAILED"),
      String((data as { message?: string }).message ?? `Request failed (${response.status})`),
    );
  }
  return data as T;
}

export interface UserDto {
  id: string;
  email: string | null;
  isGuest: boolean;
  displayName: string | null;
  interfaceLanguage: string;
  studyLanguage: string;
  grade: string | null;
  country: string | null;
  schoolAffiliation: string | null;
  reminderOptIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ObjectiveDto {
  id: string;
  collectionId: string;
  sourceId: string | null;
  slug: string;
  title: string;
  description: string;
  domain: ObjectiveDomain;
  keyIdeasJson: string[];
  commonErrorsJson: string[];
  rubricVersion: string;
  prerequisiteIdsJson: string[];
  status: "active" | "needs_review" | "archived";
}

export interface SourceDto {
  id: string;
  collectionId: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: SourceStatus;
  errorMessage: string | null;
  pageCount: number;
  currentVersion: number;
  createdAt: string;
}

export interface PassageDto {
  id: string;
  sourceId: string;
  pageNumber: number | null;
  sectionTitle: string | null;
  sequenceIndex: number;
  content: string;
  originalLanguage: string;
  needsReview: boolean;
  reviewReason: string | null;
}

export interface CollectionWithItemsDto {
  id: string;
  ownerId: string | null;
  slug: string | null;
  title: string;
  description: string;
  isStarter: boolean;
  isAiOverviewOnly: boolean;
  createdAt: string;
  sources: SourceDto[];
  objectives: ObjectiveDto[];
}

export interface TodayResponseDto {
  user: UserDto;
  recommendation: {
    type: "delayed_check" | "resume_session" | "review_cards" | "start_objective";
    title: string;
    href: string;
    demonstrated: string;
    uncertain: string;
    reason: string;
    objectiveId?: string;
  };
  lastSession: StudySessionDto | null;
  dueCounts: {
    delayedTasks: number;
    flashcards: number;
  };
  starterObjectives: ObjectiveDto[];
  collections: Array<{
    id: string;
    title: string;
    description: string;
    isStarter: boolean;
    isAiOverviewOnly: boolean;
  }>;
}

export interface EvidenceDto {
  id: string;
  objectiveId: string;
  recallState: EvidenceState;
  explanationState: EvidenceState;
  transferState: EvidenceState;
  retentionState: EvidenceState;
  hasDeferredAttempt: boolean;
  confirmedMisconception: string | null;
  misconceptionRetested: boolean;
  updatedAt: string;
}

export interface StudySessionDto {
  id: string;
  userId: string;
  objectiveId: string;
  sessionType: "study" | "delayed_check";
  delayedTaskId: string | null;
  activeMode: StudyMode;
  status: SessionStatus;
  activePracticeItemId: string | null;
  draftText: string;
  substantiveTurnCount: number;
  unproductiveStreak: number;
  unresolvedFlawedExampleJson: {
    turnId: string;
    flawSummary: string;
    flaggedAt: string;
  } | null;
  summaryJson: SessionSummaryPayload | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionTurnDto {
  id: string;
  sessionId: string;
  role: "learner" | "may" | "tutor" | "system";
  mode: StudyMode;
  content: string;
  citationsJson: CitationRef[];
  practiceItemId: string | null;
  assistanceRevealed: boolean;
  isFlawedExample: boolean;
  isGeneratedExample: boolean;
  visualAidJson: VisualAidPayload | null;
  createdAt: string;
}

export interface JevDecisionDto {
  id: string;
  sessionId: string;
  objectiveId: string;
  learnerTurnId: string;
  action: JevAction;
  evidenceTurnIdsJson: string[];
  reason: string;
  misconception: MisconceptionStatus;
  nextItemId: string | null;
  modelId: string;
  createdAt: string;
}

export interface PracticeItemDto {
  id: string;
  objectiveId: string;
  prompt: string;
  itemType: "teach_seed" | "practice" | "transfer" | "delayed_check";
  hintText: string | null;
  validationStatus: "verified" | "unverified" | "rejected";
  isReservedForDelayed: boolean;
  isGeneratedExample: boolean;
}

export interface StudySessionDetailsDto {
  session: StudySessionDto;
  objective: ObjectiveDto;
  evidence: EvidenceDto;
  turns: SessionTurnDto[];
  decisions: JevDecisionDto[];
  passages: PassageDto[];
  activeItem: PracticeItemDto | null;
  exposures: Array<{
    practiceItemId: string;
    assisted: boolean;
    solutionRevealed: boolean;
    outcome: string | null;
  }>;
}

export interface FlashcardDto {
  id: string;
  objectiveId: string;
  objectiveTitle?: string;
  sourcePassageId: string | null;
  front: string;
  back: string;
  origin: "passage" | "misconception" | "mistake" | "manual";
  status: "suggested" | "accepted" | "dismissed";
  dueAt: string;
  snoozedUntil: string | null;
  gatedByDelayedTaskId?: string | null;
}

export interface DelayedTaskDto {
  id: string;
  objectiveId: string;
  objectiveTitle: string;
  practiceItemId: string;
  promptPreview?: string;
  scheduledFor: string;
  snoozedUntil: string | null;
  status: "scheduled" | "due" | "completed" | "snoozed" | "deferred";
  interveningPracticeCount: number;
  actualDelaySeconds: number | null;
  outcome: string | null;
}

export interface ReviewQueueDto {
  user: UserDto;
  now: string;
  dueDelayedTasks: DelayedTaskDto[];
  upcomingDelayedTasks: DelayedTaskDto[];
  dueCards: FlashcardDto[];
  suggestedCards: FlashcardDto[];
  totalAcceptedCards: number;
}

export interface InsightsResponseDto {
  user: UserDto;
  objectives: Array<{
    id: string;
    slug: string;
    title: string;
    description: string;
    domain: ObjectiveDomain;
    prerequisiteIds: string[];
    evidence: {
      recall: EvidenceState;
      explanation: EvidenceState;
      transfer: EvidenceState;
      retention: EvidenceState;
      hasDeferredAttempt: boolean;
      confirmedMisconception: string | null;
      misconceptionRetested: boolean;
    };
    originalExplanation: string | null;
    revisedExplanation: string | null;
    readyToMoveOn: boolean;
    suggestedNextStep: string;
  }>;
  timeline: Array<{
    id: string;
    objectiveId: string;
    objectiveTitle: string;
    dimension: EvidenceDimension;
    previousState: EvidenceState;
    newState: EvidenceState;
    assisted: boolean;
    deferred: boolean;
    disputed: boolean;
    disputeNote: string | null;
    reason: string | null;
    modelId: string | null;
    rubricVersion: string;
    learnerResponse: string | null;
    createdAt: string;
  }>;
}

export const api = {
  // Auth
  getMe: () => requestJson<{ user: UserDto }>("/api/auth/me"),
  updatePreferences: (patch: Partial<UserDto>) =>
    requestJson<{ user: UserDto }>("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  register: (payload: {
    email: string;
    password: string;
    displayName?: string;
    syncGuestConsent: boolean;
  }) =>
    requestJson<{ user: UserDto; syncSummary: Record<string, number> | null }>(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  login: (payload: { email: string; password: string; syncGuestConsent: boolean }) =>
    requestJson<{ user: UserDto; syncSummary: Record<string, number> | null }>(
      "/api/auth/login",
      { method: "POST", body: JSON.stringify(payload) },
    ),
  logout: () => requestJson<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  deleteAccount: () =>
    requestJson<{ deleted: boolean }>("/api/auth/account", { method: "DELETE" }),

  // Today & Library
  getToday: () => requestJson<TodayResponseDto>("/api/today"),
  listLibrary: () =>
    requestJson<{ collections: CollectionWithItemsDto[] }>("/api/collections"),
  createCollection: (payload: { title: string; description?: string }) =>
    requestJson<{ collection: CollectionWithItemsDto }>("/api/collections", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  startFromTopic: (topic: string) =>
    requestJson<{
      matchedExisting: boolean;
      collection: CollectionWithItemsDto;
      objective: ObjectiveDto;
    }>("/api/collections/from-topic", {
      method: "POST",
      body: JSON.stringify({ topic }),
    }),
  uploadSource: (formData: FormData) =>
    requestJson<{ source: SourceDto; job: { id: string } }>("/api/sources/upload", {
      method: "POST",
      body: formData,
    }),
  getSourceDetail: (sourceId: string) =>
    requestJson<{ source: SourceDto; passages: PassageDto[]; objectives: ObjectiveDto[] }>(
      `/api/sources/${sourceId}`,
    ),
  confirmPassage: (
    sourceId: string,
    payload: { passageId: string; correctedContent?: string },
  ) =>
    requestJson<{ passage: PassageDto; sourceReady: boolean }>(
      `/api/sources/${sourceId}/confirm`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  retrySource: (sourceId: string) =>
    requestJson<{ sourceId: string }>(`/api/sources/${sourceId}/retry`, {
      method: "POST",
    }),
  deleteSource: (sourceId: string) =>
    requestJson<{ deleted: boolean }>(`/api/sources/${sourceId}`, {
      method: "DELETE",
    }),
  updateObjective: (
    objectiveId: string,
    payload: { title?: string; description?: string; keyIdeas?: string[] },
  ) =>
    requestJson<{ objective: ObjectiveDto }>(`/api/objectives/${objectiveId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  processJobs: () => requestJson<{ processed: number }>("/api/jobs/process", { method: "POST" }),

  // Study
  startSession: (payload: { objectiveId: string; mode?: StudyMode; forceNew?: boolean }) =>
    requestJson<StudySessionDetailsDto>("/api/study/sessions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getSession: (sessionId: string) =>
    requestJson<StudySessionDetailsDto>(`/api/study/sessions/${sessionId}`),
  saveDraft: (sessionId: string, payload: { draftText: string; activeMode?: StudyMode }) =>
    requestJson<{ session: StudySessionDto }>(`/api/study/sessions/${sessionId}/draft`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  updateSessionStatus: (
    sessionId: string,
    payload: { status: SessionStatus; activeMode?: StudyMode },
  ) =>
    requestJson<{ session: StudySessionDto }>(`/api/study/sessions/${sessionId}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  submitTeach: (sessionId: string, content: string, idempotencyKey = createIdempotencyKey("teach")) =>
    requestJson<{
      learnerTurn: SessionTurnDto;
      mayTurn: SessionTurnDto;
      decision: JevDecisionDto;
      evidence: EvidenceDto;
      summary: SessionSummaryPayload | null;
      idempotentReplay: boolean;
    }>(
      `/api/study/sessions/${sessionId}/teach`,
      { method: "POST", body: JSON.stringify({ content, idempotencyKey }) },
      idempotencyKey,
    ),
  submitExplore: (
    sessionId: string,
    question: string,
    selectedPassageId?: string | null,
    idempotencyKey = createIdempotencyKey("explore"),
  ) =>
    requestJson<{
      learnerTurn: SessionTurnDto;
      tutorTurn: SessionTurnDto;
      citations: CitationRef[];
      idempotentReplay: boolean;
    }>(
      `/api/study/sessions/${sessionId}/explore`,
      { method: "POST", body: JSON.stringify({ question, selectedPassageId, idempotencyKey }) },
      idempotencyKey,
    ),
  submitPractice: (
    sessionId: string,
    practiceItemId: string,
    content: string,
    idempotencyKey = createIdempotencyKey("practice"),
  ) =>
    requestJson<{
      learnerTurn: SessionTurnDto;
      decision: JevDecisionDto | null;
      evidence: EvidenceDto;
      verifierResult: {
        answerCorrect: boolean | null;
        reasoningStatus: string;
        notes: string;
      };
      deterministicFallback: boolean;
      idempotentReplay: boolean;
    }>(
      `/api/study/sessions/${sessionId}/practice`,
      {
        method: "POST",
        body: JSON.stringify({
          practiceItemId,
          content,
          idempotencyKey,
          allowDeterministicMathFallback: true,
        }),
      },
      idempotencyKey,
    ),
  revealHint: (sessionId: string, practiceItemId?: string | null, revealSolution = false) =>
    requestJson<{
      practiceItemId: string;
      hintText: string;
      solutionText: string | null;
      assisted: boolean;
    }>(`/api/study/sessions/${sessionId}/hint`, {
      method: "POST",
      body: JSON.stringify({ practiceItemId, revealSolution }),
    }),
  getNextPracticeItem: (sessionId: string, excludeIds: string[] = []) => {
    const q = excludeIds.length > 0 ? `?exclude=${encodeURIComponent(excludeIds.join(","))}` : "";
    return requestJson<{
      item: PracticeItemDto | null;
      reason: string;
      shouldStopEarly: boolean;
      exhausted: boolean;
      isLabeledFallbackPractice: boolean;
      queuedJobId: string | null;
    }>(`/api/study/sessions/${sessionId}/next-item${q}`);
  },

  // Review
  getReviewQueue: () => requestJson<ReviewQueueDto>("/api/review/queue"),
  createFlashcard: (payload: {
    objectiveId: string;
    front: string;
    back: string;
    sourcePassageId?: string | null;
    origin?: "passage" | "misconception" | "mistake" | "manual";
    status?: "suggested" | "accepted";
  }) =>
    requestJson<{ card: FlashcardDto }>("/api/review/cards", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateFlashcard: (
    cardId: string,
    payload: {
      front?: string;
      back?: string;
      status?: "suggested" | "accepted" | "dismissed";
      snoozeDays?: number;
    },
  ) =>
    requestJson<{ card: FlashcardDto }>(`/api/review/cards/${cardId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deleteFlashcard: (cardId: string) =>
    requestJson<{ deleted: boolean }>(`/api/review/cards/${cardId}`, {
      method: "DELETE",
    }),
  mergeFlashcards: (sourceCardId: string, targetCardId: string) =>
    requestJson<{ card: FlashcardDto }>("/api/review/cards/merge", {
      method: "POST",
      body: JSON.stringify({ sourceCardId, targetCardId }),
    }),
  rateFlashcard: (
    cardId: string,
    rating: FsrsRating,
    idempotencyKey = createIdempotencyKey("rate"),
  ) =>
    requestJson<{ card: FlashcardDto; idempotentReplay: boolean }>(
      `/api/review/cards/${cardId}/rate`,
      { method: "POST", body: JSON.stringify({ rating, idempotencyKey }) },
      idempotencyKey,
    ),
  startDelayedCheck: (taskId: string) =>
    requestJson<StudySessionDetailsDto>(`/api/review/delayed/${taskId}/start`, {
      method: "POST",
    }),
  snoozeDelayedCheck: (taskId: string, days: number) =>
    requestJson<{ task: DelayedTaskDto }>(`/api/review/delayed/${taskId}/snooze`, {
      method: "POST",
      body: JSON.stringify({ days }),
    }),

  // Insights
  getInsights: () => requestJson<InsightsResponseDto>("/api/insights"),
  disputeEvidence: (eventId: string, note: string) =>
    requestJson<{
      event: { id: string; disputed: boolean };
      retrySession: StudySessionDetailsDto;
    }>("/api/insights/dispute", {
      method: "POST",
      body: JSON.stringify({ eventId, note }),
    }),
};
