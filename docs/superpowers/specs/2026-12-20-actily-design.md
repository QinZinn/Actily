# Actily — System & Product Design Specification

**Date:** 2026-12-20  
**Status:** Approved  
**Target Deployment:** Vercel (Next.js App Router + TypeScript)  
**AI Provider:** OpenRouter (environment-configured model IDs; zero hard-coded model names)

---

## 1. Intent & Why

Actily is an English-first active learning web application for independent learners worldwide (school/university students, professionals, and self-directed learners). Rather than passive reading or percentage-based quizzes, Actily uncovers gaps in understanding by having the learner:

1. **Teach** a curious AI learner (**May**) in their own words.
2. **Test** their explanation on unseen transfer problems where incomplete rules break.
3. **Revisit** concepts later via FSRS flashcards and an independent 7-day delayed application check.

This build targets a complete, working hackathon v1 deployed on Vercel that satisfies all four implementation stages and every Definition of Done criterion without over-engineering for 1,000+ concurrent users.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Ship all four v1 stages in order:
  1. Persistent starter-unit learning loop (**Comparing fractions** and **Correlation vs. causation**).
  2. Private study material ingestion (PDF, DOCX, TXT) and cited Q&A / Explore tutoring.
  3. Adaptive practice, FSRS flashcards (`0.90` desired retention), 7-day delayed application tasks, and Insights (objective map, dated evidence, dispute & retry).
  4. Accessibility, security/ownership isolation, provider-error resilience, data export/deletion, and automated unit/integration/E2E verification.
- Provide five primary destinations: **Today**, **Library**, **Study** (Explore / Teach / Practice in one unified workspace), **Review**, and **Insights**.
- Keep English as the default everywhere with UI strings stored in locale files (`src/locales/en.json`), separate `interfaceLanguage` and `studyLanguage` preferences, preserved original passages/citations, and `Intl`-based local date/time/number formatting.
- Support guest onboarding on starter units (no mandatory grade, country, or school) with transparent guest-storage disclosure and explicit-consent migration to a synced account.

### Non-Goals (Deferred Beyond v1)
- Classroom administration, teacher dashboards, or multi-tenant school hierarchies.
- Bulk question imports, voice input/output, additional translated UI locale bundles beyond the `en` baseline, and paid billing plans.
- High-scale distributed worker fleets (Redis/Kafka/separate worker clusters).

### Anti-Goals (Failure Modes Even If Technically Functional)
- Scripted dialogue trees, static prototypes, or fake/simulated AI responses silently substituted when OpenRouter is unavailable.
- Hard-coded AI model names anywhere in application code.
- Percentage mastery scores, 85% pass cutoffs, or consecutive pass streaks.
- Creating a confirmed misconception from a single ambiguous answer.
- Leaking unseen 7-day delayed check answers into normal practice or flashcard review.
- Cross-account document retrieval or leaving deleted source passages in search/vector indexes.

---

## 3. Constraints & Delivery Rules

1. **Git discipline:** Commit after each completed feature.
2. **Frontend workflow:** Build frontend UI/pages/components by invoking `codex` CLI (`codex --model gpt-6.3-astra -c 'model_reasoning_effort="xhigh"'`) using the `.agents/skills/ui-ux-pro-max` skill, consuming the typed backend REST API contracts and `src/locales/en.json`. If `codex` fails due to auth/quota/model error, pause and ask the user before switching models.
3. **Deployment target:** Vercel (serverless Next.js runtime; no native OS binaries like local Tesseract or long-running daemon processes required).
4. **No hard-coded model names:** Every AI role reads its model identifier from environment variables (with an optional shared `OPENROUTER_DEFAULT_MODEL` fallback). If required OpenRouter configuration is missing or the provider fails, the server returns explicit typed errors and the UI preserves drafts while keeping reading and verified exercises usable.
5. **AI provider:** OpenRouter via a replaceable server-side adapter interface.
6. **Zero extra host software required locally:** Development and automated tests must run on Windows with Node 26 + pnpm without requiring local PostgreSQL or Docker installation.

---

## 4. Architecture Approaches

### Approach A — Modular Monolith with REST APIs, Drizzle/PostgreSQL + PGlite Dev/Test Driver, and Server-Orchestrated OpenRouter Adapters *(Selected)*
- Single Next.js App Router (TypeScript) codebase on Vercel with strict server module boundaries: `ai/`, `learning/`, `ingestion/`, `storage/`, `auth/`, `db/`.
- **Database:** Drizzle ORM targeting PostgreSQL + `pgvector`. In production (Vercel), connects to any standard Postgres + `pgvector` via `DATABASE_URL` (e.g., Neon or Supabase Postgres). Locally and in automated tests (when `DATABASE_URL` is omitted or uses `pglite://`), runs the exact same PostgreSQL schema and SQL migrations in-process via `@electric-sql/pglite` with its built-in `vector` extension.
- **Storage:** Replaceable `StorageProvider` interface supporting S3/R2, Vercel Blob (private), and local filesystem fallback for dev/tests. All file access is authorized server-side.
- **Background Jobs:** DB-backed `background_jobs` table triggered asynchronously via Next.js `after()` and re-entrant/retryable via `POST /api/jobs/process` (for Vercel Cron or manual retry).
- **Frontend/Backend Contract:** Clean typed JSON REST routes with `Idempotency-Key` support, shared DTO types, and `src/locales/en.json` so Codex can build/iterate on the UI independently without risking state-machine or DB regressions.
- **Trade-offs:** Slightly more API route boilerplate than Server Actions, and very large OCR-heavy PDFs are bounded by Vercel Function execution limits (acceptable for hackathon v1 with the 15 MB / 20-page cap).

### Approach B — Server Actions + Direct AI SDK Streaming Monolith *(Rejected)*
- Couples React components directly to Next.js Server Actions and AI SDK hooks.
- **Why rejected:** Harder to enforce strict REST idempotency, cross-account ownership tests, and injected clock tests; creates tight coupling between backend domain invariants and Codex-generated frontend code.

---

## 5. System Architecture & Module Boundaries

```text
src/
├── app/
│   ├── (learner)/                 # 5 primary destinations: /today, /library, /study, /review, /insights
│   ├── api/
│   │   ├── auth/                  # guest init, register, login, logout, sync-guest, me, export, delete-account
│   │   ├── today/                 # single recommendation + resume + due counts
│   │   ├── collections/           # CRUD collections + starter units
│   │   ├── sources/               # upload (multipart), status, passages, confirm-review, retry, delete
│   │   ├── objectives/            # list, edit, prerequisite map, insights, dispute
│   │   ├── study/                 # sessions, autosave draft, teach turn, explore Q&A, practice submit, hint/reveal, pause/exit
│   │   ├── review/                # queue (delayed tasks first, then due cards), flashcard CRUD/suggestions, FSRS rate, snooze, delayed submit
│   │   └── jobs/process/          # async worker processor (retry-safe, secret-protected for Cron)
├── components/                    # UI built via Codex + ui-ux-pro-max
├── locales/
│   └── en.json                    # All English UI copy (no hardcoded UI strings in logic)
├── lib/
│   ├── types/                     # Shared API DTOs & Zod schemas
│   └── format.ts                  # Intl local date/time/number formatting helpers
└── server/
    ├── db/                        # Drizzle schema, SQL migrations, pg / pglite client factory, starter seed
    ├── auth/                      # Guest cookie, password scrypt, signed HTTP-only session cookie, ownership guards
    ├── ai/                        # OpenRouter client, replaceable AiProvider interface, May/Jev/Tutor/Ingest prompts
    ├── learning/
    │   ├── jev-engine.ts          # Server-side Jev validation, state transitions, evidence updates
    │   ├── verifiers/             # Exact fraction math verifier + conceptual rubric verifier
    │   ├── selector.ts            # Adaptive question selector (misconception -> unseen transfer -> older)
    │   ├── fsrs.ts                # ts-fsrs wrapper (0.90 retention)
    │   ├── delayed-scheduler.ts   # 7-day unseen delayed check scheduler + intervening practice tracker
    │   └── clock.ts               # Injectable Clock for production & simulated-clock tests
    ├── ingestion/                 # Magic-byte validation, PDF/DOCX/TXT extraction, OpenRouter OCR fallback, chunking, indexing
    └── storage/                   # StorageProvider interface + local / S3-R2 / Vercel Blob adapters
```

---

## 6. Authentication, Guest Storage & Data Ownership

- **Guest Mode (Default on First Visit):**
  - First visit initializes an anonymous guest user (`isGuest = true`) linked via a signed HTTP-only cookie (`actily_session`).
  - **Today** and onboarding display a clear, plain-language notice explaining that guest progress is tied to this browser session until synced to an account, with a one-click option to create an account or sign in.
  - Guests can immediately start either starter unit without entering grade, country, or school affiliation.
- **Account Auth & Consent-Based Sync:**
  - Email + password authentication (`scrypt` + random salt; signed JWT/HMAC session cookie via `jose`; `httpOnly`, `sameSite: lax`, `secure` in prod).
  - Optional profile fields: `displayName`, `interfaceLanguage` (default `"en"`), `studyLanguage` (default `"en"`), `grade` (optional), `country` (optional), `schoolAffiliation` (optional), `reminderOptIn` (boolean).
  - When a guest registers or signs in, the app prompts for **explicit consent** ("Sync your guest progress and study materials to this account?") before atomically transferring ownership of guest sessions, evidence, collections, sources, cards, and delayed tasks (`syncGuestToUser`, idempotent).
- **Ownership & Privacy Enforcement:**
  - Every private API route, retrieval query, and file download verifies `record.ownerId === currentUser.id` (or `isStarter === true` for public reviewed starter collections/objectives).
  - Another account attempting to access, query, or cite a private collection/source receives `404`/`403` and zero passage leakage.
  - **Export & Deletion:** `GET /api/auth/export` exports user profile, collections, objectives, sessions, evidence, and cards as JSON. Deleting a source (`DELETE /api/sources/:id`) atomically removes the stored file object, `sources`, `source_versions`, `passages` (including vector/text indexes), and derived unverified items. Deleting an account cascades all user data and storage objects.

---

## 7. Data Model (PostgreSQL + pgvector)

All tables use UUID primary keys, explicit foreign keys with cascading deletes where appropriate, and timestamps in UTC (`timestamptz`).

| Table | Purpose & Key Columns |
| --- | --- |
| `users` | `id`, `email` (unique nullable), `passwordHash` (nullable), `isGuest`, `displayName`, `interfaceLanguage`, `studyLanguage`, `grade`, `country`, `schoolAffiliation`, `reminderOptIn`, `createdAt`, `updatedAt` |
| `collections` | `id`, `ownerId` (nullable for starter), `title`, `description`, `isStarter`, `createdAt`, `updatedAt` |
| `sources` | `id`, `collectionId`, `ownerId`, `title`, `fileName`, `mimeType`, `sizeBytes`, `storageKey`, `status` (`queued` \| `processing` \| `needs_review` \| `ready` \| `failed`), `errorMessage`, `pageCount`, `currentVersion`, `createdAt`, `updatedAt` |
| `source_versions` | `id`, `sourceId`, `versionNumber`, `extractionSummaryJson`, `createdAt` |
| `passages` | `id`, `sourceId`, `sourceVersionId`, `ownerId`, `pageNumber`, `sectionTitle`, `sequenceIndex`, `content`, `originalLanguage`, `needsReview`, `reviewReason`, `embedding` (`vector` nullable, dimension configured via env `EMBEDDING_DIMENSIONS`, default `1536`), `searchText`, `createdAt` |
| `objectives` | `id`, `collectionId`, `sourceId` (nullable), `ownerId` (nullable for starter), `slug`, `title`, `description`, `domain` (`math_fractions` \| `conceptual` \| `general`), `keyIdeasJson`, `commonErrorsJson`, `rubricJson`, `rubricVersion`, `prerequisiteIdsJson`, `status` (`active` \| `needs_review` \| `archived`), `createdAt`, `updatedAt` |
| `practice_items` | `id`, `objectiveId`, `sourceId` (nullable), `passageIdsJson`, `prompt`, `itemType` (`teach_seed` \| `practice` \| `transfer` \| `delayed_check`), `expectedReasoning`, `acceptedAlternativesJson`, `verifierSpecJson`, `validationStatus` (`verified` \| `unverified` \| `rejected`), `isReservedForDelayed`, `isGeneratedExample`, `createdAt` |
| `study_sessions` | `id`, `userId`, `objectiveId`, `sessionType` (`study` \| `delayed_check`), `delayedTaskId` (nullable), `activeMode` (`explore` \| `teach` \| `practice`), `status` (`active` \| `paused` \| `completed` \| `exited`), `draftText`, `substantiveTurnCount`, `unproductiveStreak`, `unresolvedFlawedExampleJson`, `summaryJson`, `createdAt`, `updatedAt`, `completedAt` |
| `session_turns` | `id`, `sessionId`, `userId`, `role` (`learner` \| `may` \| `tutor` \| `system`), `mode` (`explore` \| `teach` \| `practice`), `content`, `citationsJson`, `practiceItemId` (nullable), `assistanceRevealed`, `isFlawedExample`, `visualAidJson`, `idempotencyKey` (unique per session), `createdAt` |
| `jev_decisions` | `id`, `sessionId`, `objectiveId`, `learnerTurnId`, `action`, `evidenceTurnIdsJson`, `reason`, `misconception` (`none` \| `unconfirmed` \| `confirmed` \| `resolved`), `evidenceUpdatesJson`, `nextItemId`, `verifierResultJson`, `modelId`, `promptVersion`, `rawOutputJson`, `createdAt` |
| `objective_evidence` | `id`, `userId`, `objectiveId` (unique pair), `recallState`, `explanationState`, `transferState`, `retentionState` (each: `not_attempted` \| `with_help` \| `independent` \| `needs_recheck`), `hasDeferredAttempt`, `confirmedMisconception`, `misconceptionRetested`, `updatedAt` |
| `evidence_events` | `id`, `userId`, `objectiveId`, `dimension`, `previousState`, `newState`, `sourceTurnId`, `decisionId`, `rubricVersion`, `assisted`, `deferred`, `disputed`, `disputeNote`, `createdAt` |
| `item_exposures` | `id`, `userId`, `practiceItemId`, `sessionId`, `exposedAt`, `solutionRevealed`, `assisted`, `outcome`, `idempotencyKey` (unique per user+item+session) |
| `flashcards` | `id`, `userId`, `objectiveId`, `sourcePassageId` (nullable), `front`, `back`, `origin` (`passage` \| `misconception` \| `mistake` \| `manual`), `status` (`suggested` \| `accepted` \| `dismissed`), `fsrsStateJson`, `dueAt`, `snoozedUntil`, `createdAt`, `updatedAt` |
| `card_reviews` | `id`, `cardId`, `userId`, `rating` (`again` \| `hard` \| `good` \| `easy`), `scheduledDays`, `elapsedDays`, `previousStateJson`, `newStateJson`, `reviewedAt`, `idempotencyKey` (unique) |
| `delayed_tasks` | `id`, `userId`, `objectiveId`, `practiceItemId`, `triggerEvidenceEventId`, `scheduledFor`, `snoozedUntil`, `completedAt`, `status` (`scheduled` \| `due` \| `completed` \| `snoozed` \| `deferred`), `interveningPracticeCount`, `actualDelaySeconds`, `outcome`, `createdAt` |
| `background_jobs` | `id`, `userId`, `type` (`ingest_source` \| `generate_items`), `payloadJson`, `status` (`queued` \| `processing` \| `completed` \| `failed`), `attempts`, `maxAttempts`, `lastError`, `lockedAt`, `createdAt`, `updatedAt` |

---

## 8. AI Architecture & Jev Decision Contract

### 8.1 OpenRouter Adapter & Environment Variables (No Hard-Coded Models)
All AI calls go through `src/server/ai/provider.ts` (`AiProvider` interface) with `OpenRouterAiProvider` as the production implementation:
- `OPENROUTER_API_KEY` (required in production)
- `OPENROUTER_BASE_URL` (optional, default `https://openrouter.ai/api/v1`)
- `OPENROUTER_DEFAULT_MODEL` (optional fallback if a role-specific variable is unset)
- Role-specific model variables (zero defaults hard-coded in source):
  - `OPENROUTER_MODEL_MAY`
  - `OPENROUTER_MODEL_JEV`
  - `OPENROUTER_MODEL_TUTOR`
  - `OPENROUTER_MODEL_INGEST`
  - `OPENROUTER_MODEL_OCR` (optional; if unset, scanned PDF pages needing OCR are flagged `needs_review`)
  - `OPENROUTER_MODEL_EMBEDDING` (optional; if unset, retrieval uses PostgreSQL full-text + lexical passage ranking alongside pgvector schema readiness)

If an OpenRouter call fails or the required model/key env var is missing, the server returns HTTP `503` with `{ code: "AI_UNAVAILABLE", message }`. The UI displays a respectful notice, preserves unsent drafts in DB + local storage, and keeps the following functional without AI *[Architect call]*:
- Source reading, passage inspection, and flashcard FSRS recall/self-rating remain fully functional.
- Verified practice prompts remain viewable and draftable; for `math_fractions` items, the server exposes an explicit deterministic arithmetic check (`AI tutor unavailable — deterministic math check only; reasoning review queued until AI reconnects`, recorded as a `deferred` attempt without fabricating Jev feedback).
- Teach, Explore Q&A, and conceptual Jev grading return `503 AI_UNAVAILABLE` with one-click retry — **never substituting simulated AI feedback silently.**

### 8.2 Distinct Roles
1. **Jev (Internal Decision Engine):**
   - Inputs: current objective + rubric + rubricVersion, relevant source excerpts, **strictly separated** `learnerTurns` vs `mayTurns`, current `objective_evidence`, assistance history for the active item/session, deterministic verifier output, `substantiveTurnCount`, `unproductiveStreak`, and available candidate `nextItemId`s (already filtered to exclude exposed, near-duplicate, unverified, and delayed-reserved items).
   - Structured output (validated with Zod before any DB mutation):
     ```json
     {
       "action": "clarify",
       "objectiveId": "compare-fractions",
       "evidenceTurnIds": ["turn_12"],
       "reason": "The answer is correct, but the rule's scope is unclear.",
       "misconception": "unconfirmed",
       "evidenceUpdates": [],
       "nextItemId": null
     }
     ```
   - Allowed `action` values: `honor_request`, `defer`, `clarify`, `check_calculation`, `address_misconception`, `change_representation`, `offer_transfer`, `record_success`, `summarize`.
   - **Server-Side Invariants (Enforced Deterministically in `jev-engine.ts`):**
     - `evidenceTurnIds` must all exist in the current session with `role === "learner"`.
     - If `misconception === "confirmed"`, server verifies either prior contrasting challenge was endorsed by learner OR learner independently applied an invalid rule; otherwise downgrades `"confirmed"` to `"unconfirmed"` (an ambiguous answer alone never creates a confirmed misconception).
     - If the current item or turn had assistance revealed (`hint`, `solution`, or `source` revealed for the active question; accessibility aids excluded), any positive evidence update is capped at `with_help` (never `independent`).
     - A new contradiction against a previously `independent` dimension transitions that dimension to `needs_recheck` while preserving all historical `evidence_events`.
     - If `unproductiveStreak >= 2` on the same issue, server coerces `change_representation` (e.g., visual equal-length fraction bars or concrete everyday analogy) or offers a break.
     - After `6` substantive learner responses, server prompts a concise session summary (original claim, revision, one successful action, next step) while allowing the learner to continue.
     - `nextItemId` must belong to the server's eligible candidate pool (never exposed, never unverified, never `isReservedForDelayed`).
     - Stores user-facing `reason` and actual `modelId` from OpenRouter response metadata.

2. **May (Curious AI Learner):**
   - Receives Jev's validated decision + conversation context.
   - Speaks in plain, respectful English; asks **one focused question at a time**.
   - Applies the learner's stated rule to a contrasting case where an incomplete rule fails (e.g., `1/3` vs `3/5` when learner says "smaller denominator is larger"; or a new setting when testing correlation vs. causation).
   - Accepts corrections from the learner (`Learner corrects May`).
   - Whenever May presents a deliberately flawed example (`isFlawedExample = true`), the session stores `unresolvedFlawedExampleJson` until the flaw is explicitly resolved; if the learner exits early, the correction is flagged for the next visit.

3. **Tutor (Source Explainer):**
   - Used in **Explore** mode and whenever the learner clicks **Ask for help** / **Explain from source** in Study.
   - Answers strictly grounded in retrieved passages with clickable citation chips (`[p. 2, §1]`).
   - Explicitly labels any generated example (`Generated example`) and states plainly when the source material does not answer the question.
   - Preserves original passage text and citations verbatim even when explaining in a different `studyLanguage`.

### 8.3 Verifiers
- **Math Verifier (`fraction-verifier.ts`):** Exact rational arithmetic using `BigInt` (`num/den` parsing, GCD reduction, exact comparison). Detects:
  - Correct final comparison vs. wrong comparison.
  - Arithmetic slip (valid common-denominator or cross-multiplication reasoning with a slip in the multiplication/comparison step -> triggers `check_calculation` while preserving valid reasoning).
  - Alternate valid methods (common denominator, cross-multiplication, benchmark to `1/2` or `1`, unit-fraction size reasoning).
  - Heuristic failure check (e.g. testing "smaller denominator = bigger" against `1/3` vs `3/5`).
- **Conceptual Verifier (`conceptual-verifier.ts`):** Used for **Correlation vs. causation** and uploaded non-math subjects. Checks presence of key rubric components (confounding/common-cause variable, distinction between association and causal link, transfer to a new domain, unsupported causal leap, source-grounding check) and flags missing/unreliable context so Jev defers cleanly rather than guessing.

---

## 9. Evidence Model, Adaptive Practice, FSRS & Delayed Checks

### 9.1 Four Evidence Dimensions
Tracked independently per `(userId, objectiveId)`:
- `Recall`: retrieve an idea/procedure without content hints.
- `Explanation`: state why it works and when it applies.
- `Transfer`: solve and justify a genuinely new case independently.
- `Retention`: independently solve and justify an unseen follow-up after the 7-day delay.

States: `not_attempted`, `with_help`, `independent`, `needs_recheck`. Deferred attempts are recorded separately (`deferred = true`) and never silently downgrade or inflate evidence.  
**Recommendation to move on:** when both `Explanation` and `Transfer` are `independent` and any confirmed misconception has been retested. Learners can always continue studying. No percentage scores anywhere.

**Dimension Transition Rules *[Architect call]*:**
- `Recall`: updated by unassisted retrieval in Teach/Practice via Jev, and by unassisted FSRS card recall (`Good`/`Easy` may promote `not_attempted` -> `independent`; `Again` on `independent` sets `needs_recheck`). FSRS ratings **never** update `Explanation`, `Transfer`, or `Retention`.
- `Explanation` & `Transfer`: updated exclusively via validated `jev_decisions` in Teach/Practice sessions.
- `Retention`: updated exclusively via a dedicated delayed-check `study_sessions` record (`sessionType = "delayed_check"`, `delayedTaskId` set) flowing through the standard `session_turns` -> `jev_decisions` -> `evidence_events` pipeline (up to 2 follow-up turns for clarification or calculation checks). If the delayed check ends as `with_help` or `needs_recheck`, the learner is offered a fresh 7-day follow-up scheduled on another unseen reserved item (at least 2 reserved items are seeded/generated per objective).

### 9.2 Adaptive Question Selection
- Quick practice defaults to up to **5 questions** per session, stopping early once the objective has sufficient independent evidence. No fixed difficulty quotas.
- Selection priority:
  1. Retest a `confirmed` (un-retested) misconception.
  2. Unseen `transfer` application item.
  3. Older/untested objective material.
- Always excludes: items with `solutionRevealed = true`, recently seen near-duplicates, `validationStatus !== "verified"`, and `isReservedForDelayed === true`.
- If the verified bank is exhausted, offers clearly labeled extra practice (`Unverified practice — does not count as independent evidence`) and queues a `generate_items` background job.

### 9.3 Review: FSRS & 7-Day Delayed Tasks
- **Flashcard suggestions:** Generated from saved passages, confirmed misunderstandings, and corrected mistakes. Learners can **accept, edit, merge, dismiss, or delete** cards.
- **Recall prompt:** Front is shown first; learner recalls before revealing the back and rating `Again`, `Hard`, `Good`, or `Easy`.
- **FSRS:** Powered by `ts-fsrs` with `request_retention: 0.90`. Full card state and immutable `card_reviews` log persisted per card.
- **7-Day Delayed Application Task:**
  - Automatically scheduled `7 days` (`+7 * 24h` via injected `Clock`) after the learner's first `independent` Transfer evidence for an objective.
  - Selects a reserved unseen `isReservedForDelayed = true` item for that objective.
  - Tracks `interveningPracticeCount` and `actualDelaySeconds`.
  - **Leakage prevention:** Review screen always surfaces due **Delayed Application Tasks** in a dedicated priority section **above/before** related flashcards (and locks/defers related cards until the delayed check is completed or explicitly snoozed).
  - Supports **snooze** (e.g., +1 day / +3 days) and optional `reminderOptIn` preference *[Architect call: v1 hackathon stores `reminderOptIn` in `users`, surfaces in-app reminder banners on `/today` and `/review`, and exposes a pluggable `NotificationAdapter` interface without requiring an external email/push provider]*.
  - Card ratings **never** update `Transfer` or `Retention` dimensions.

---

## 10. Private Study Materials & Ingestion Pipeline

- **Upload Limits (shown clearly before upload & enforced server-side):**
  - Max **5 files** per collection.
  - Max **15 MB** per file.
  - Max **20 rendered pages** per file.
  - Supported formats: `PDF`, `DOCX`, `TXT` (validated by MIME type and magic bytes).
- **Async Processing & States:**
  - States per source: `queued` -> `processing` -> `needs_review` | `ready` | `failed`.
  - Processing triggered immediately via Next.js `after()` and retryable via `POST /api/sources/:id/retry` or `/api/jobs/process`.
  - **Extraction strategy:**
    1. Extract selectable text first (`pdfjs-dist` pure JS per page, `mammoth` for DOCX, UTF-8 for TXT).
    2. If a PDF page has low/empty selectable text (`< 30` chars), extract that single page as a standalone PDF slice using `pdf-lib` (pure JS, zero native binaries) and send it as base64 `application/pdf` via OpenRouter's file input to `OPENROUTER_MODEL_OCR` when configured *[Architect call]*. If `OPENROUTER_MODEL_OCR` is unset or OCR yields low-confidence text/formulas, mark only that page's passage `needs_review` while keeping all valid pages `ready` and usable (`partial usability`).
    3. Flag uncertain formulas or missing context for learner confirmation before grading.
    4. Index passages by `(sourceId, sourceVersionId, pageNumber, sectionTitle, sequenceIndex)`.
    5. Generate embeddings via `OPENROUTER_MODEL_EMBEDDING` (stored in `pgvector` when configured) and populate full-text search terms for reliable hybrid retrieval.
    6. Propose objectives, prerequisites, key ideas, common errors, and candidate practice items via `OPENROUTER_MODEL_INGEST`.
    7. **Automated Verification & Delayed Item Reservation *[Architect call]*:** Inside `ingest_source` and `generate_items`, a server-side validation pass checks every candidate item against non-`needs_review` passages (grounding, rubric completeness, no near-duplicate overlap). Items passing grounding validation on confirmed passages are promoted to `validationStatus: "verified"`, and at least 2 unseen items per objective are tagged `isReservedForDelayed: true` (never previewed in Library to prevent spoiling). Items tied to `needs_review` passages or failing validation remain `unverified` (labeled practice only, excluded from independent assessment). Manual confirmation in Library only covers `needs_review` passages and editable objectives.
  - **Prompt Injection Defense:** Uploaded passage text is strictly delimited as untrusted quoted data in AI system prompts and rendered with safe text escaping in React (never `dangerouslySetInnerHTML`).

---

## 11. Starter Units (Seeded & Reviewed)

Both starter units are seeded via idempotent migration/seed scripts with reviewed passages, rubrics, contrasting scenarios, verified practice/transfer items, and reserved 7-day delayed check items:

1. **Comparing fractions (`compare-fractions`)**
   - Passages covering unit fractions, same-numerator reasoning, common denominators, cross-multiplication, and visual bar models.
   - Seed prompt: *"Which is larger, 2/5 or 2/7? Teach me how you decide."*
   - Contrasting case for incomplete "smaller denominator" rule: `1/3` vs `3/5` (plus visual equal-length fraction bars if learner endorses the invalid rule).
   - Unseen transfer items (e.g., comparing `5/8` vs `5/12`, `3/4` vs `5/6`, recipe/measurement word contexts) + reserved unseen delayed check items.
2. **Correlation vs. causation (`correlation-vs-causation`)**
   - Passages covering correlation, confounding/common-cause variables, reverse causality, coincidence, and controlled comparison.
   - Seed prompt: *"Ice cream sales and sunburns both rise in the same months. Does selling more ice cream cause more sunburns? Teach me how to think about this."*
   - Contrasting/transfer scenarios in completely different settings (e.g., number of firefighters & property damage, umbrella sales & traffic collisions, children's shoe size & reading scores) + reserved unseen delayed check items.
   - Runs purely on the conceptual rubric verifier + Jev (zero dependency on math verifier).

---

## 12. Five Primary Learner Destinations (UI Spec for Codex + `ui-ux-pro-max`)

All UI copy lives in `src/locales/en.json`. Every screen has one clear primary next action, calm respectful tone suitable for adults and students, keyboard navigation, and responsive mobile + desktop layouts:

1. **Today (`/today`):**
   - "What do you want to learn?" quick starter: pick a starter unit, enter any free-text topic, or jump to upload. *[Architect call: entering a free-text topic first matches existing starter/library objectives; if unmatched, `POST /api/collections/from-topic` creates a private collection with an AI-proposed objective, rubric, and verified starter prompts via `OPENROUTER_MODEL_INGEST`, labeled as AI-generated overview until the learner attaches private source material.]*
   - Single recommended next task with plain-language reason (what was demonstrated, what remains uncertain, why this step is next).
   - Resume last session card, due review count summary, and guest storage notice with optional "Sync to account" action.
2. **Library (`/library`):**
   - Reviewed starter units + private collections.
   - Create collection, upload PDF/DOCX/TXT with upfront limit disclosure (5 files, 15 MB, 20 pages), live async status badges (`queued`, `processing`, `needs_review`, `ready`, `failed`), retry failed processing, inspect/confirm extracted passages, edit objectives, and delete sources.
3. **Study (`/study/[objectiveId]`):**
   - Persistent header showing active objective + 4 evidence dimension badges (no percentages) + Pause / Skip / Exit without penalty.
   - Unified mode switcher (**Explore** | **Teach** | **Practice**) preserving context and autosaved drafts.
   - **Explore:** Chat-first & document-first split view on desktop; mobile bottom sheet for clicking citations (`[p. 2]`); text selection on a passage starts a contextual question; labeled generated examples.
   - **Teach:** Conversational canvas with **May**, single focused question, optional equal-length bar visual aid when triggered, "Correct May" / "Ask Tutor for help" controls, clear assistance indicator when help is opened, and concise session summary card.
   - **Practice:** Adaptive problem card with free-form response box, optional hint (explicitly notes it marks the attempt `With help`), immediate reasoned feedback from Jev, and offer of a fresh unseen item after assisted attempts.
4. **Review (`/review`):**
   - Two clearly separated sections: **Delayed Application Checks** (always shown first to prevent answer leakage) and **Flashcards (FSRS)**.
   - Flashcard suggestion inbox (accept, edit, merge, dismiss, delete).
   - Recall-before-reveal interaction + `Again / Hard / Good / Easy` buttons + Snooze controls + optional reminder toggle.
5. **Insights (`/insights`):**
   - Interactive objective & prerequisite map showing the 4 evidence states per objective.
   - Dated evidence timeline showing original vs. revised explanations, assistance used, Jev's recorded reason, and a **Dispute & Retry** flow (marks event disputed and launches a fresh verification attempt).
   - Account settings drawer/section: optional grade/country/school, interface vs. study language, data export (JSON), and account deletion.

---

## 13. Testing, Security & Verification Plan

- **Unit & Domain Tests (Vitest):**
  - Exact fraction math verifier (alternate methods, arithmetic slips, contrasting counterexamples).
  - Conceptual rubric verifier (no math dependency).
  - Jev server-side validation: two correct answers with different explanations produce different follow-ups; ambiguous answer never confirms misconception; hint/reveal caps evidence at `With help`; fresh unseen attempt upgrades to `Independent`; learner correcting May resolves flawed example.
  - Idempotent retries: reloading/retrying turns, practice submissions, or reviews never duplicates records or progress.
  - Simulated `Clock` tests: FSRS scheduling (`0.90` retention) + 7-day delayed task creation, intervening practice counting, and strict leakage prevention (no delayed item appears in practice or after related cards).
- **Integration Tests (Vitest + PGlite PostgreSQL/pgvector):**
  - Full migration + seed verification.
  - Private document upload -> extraction -> cited Q&A -> cross-account access denial -> source deletion removes passages from retrieval.
  - Guest-to-account sync with consent.
  - OpenRouter provider-error handling (503 preserves drafts, never fakes AI output).
- **End-to-End Tests (Playwright):**
  - Desktop & mobile viewport flows: new guest completes a lesson in English without entering grade or country; switches Explore/Teach/Practice with draft autosave; uploads a TXT/PDF/DOCX document and inspects citations; reviews delayed check & FSRS card; disputes evidence in Insights.
- **Deliverables:** SQL migrations, seed script, `.env.example`, `README.md` setup + Vercel deployment guide, passing build & test suite report, plus honest listing of any unverified live integrations (e.g., live OpenRouter API call if no key is provided in local test env).

---

## 14. Left to the Builder

- Visual design system tokens (palette, typography, spacing, dark/light contrast, motion) — owned by Codex via `.agents/skills/ui-ux-pro-max`.
- Exact SQL index definitions and Drizzle query helpers.
- Exact prompt wording details inside `src/server/ai/prompts/*` as long as they satisfy the Jev JSON contract, May's single-question behavior, Tutor's citation rules, and untrusted-content delimiting.
- Choice of standard npm packages for PDF/DOCX parsing (`pdf-parse`/`pdfjs-dist`, `mammoth`), validation (`zod`), auth (`jose`), and testing (`vitest`, `@playwright/test`), verified compatible with Vercel Node runtime.
