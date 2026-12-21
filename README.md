# Actily

**Actily** is an English-first active learning web application for independent learners worldwide. Learners uncover gaps in their understanding by teaching an AI learner (**May**), testing their explanation on unseen transfer problems, and revisiting concepts later through FSRS flashcards and independent 7-day delayed application checks.

## Architecture Overview

- **Framework:** Next.js 15 (App Router, TypeScript, Tailwind CSS v4), Vercel-ready.
- **Database:** Drizzle ORM targeting PostgreSQL + `pgvector` (`DATABASE_URL`). When `DATABASE_URL` is unset locally, Actily automatically runs the exact same PostgreSQL schema and SQL migrations in-process via `@electric-sql/pglite` (with `pgvector`).
- **AI Roles (OpenRouter):** Distinct server-side roles for **May** (curious AI learner), **Jev** (structured JSON pedagogical decision engine validated deterministically on the server), **Tutor** (source-grounded explainer with verbatim passage citations), **Ingest**, **OCR**, and **Embeddings**.
  - **Zero hard-coded model names:** every role resolves its model ID strictly from environment variables (`OPENROUTER_MODEL_*` / `OPENROUTER_DEFAULT_MODEL`).
  - **No silent fake AI:** when OpenRouter is unconfigured or unavailable, the server returns `503 AI_UNAVAILABLE`, preserves learner drafts, and keeps source reading, FSRS flashcards, and explicitly labeled deterministic fraction arithmetic checks functional.
- **Evidence Model:** Four independent dimensions per objective (**Recall**, **Explanation**, **Transfer**, **Retention**) with states **Not attempted**, **With help**, **Independent**, and **Needs recheck** (never percentage mastery scores).
- **Spaced Review:** `ts-fsrs` configured at `0.90` desired retention plus separate 7-day delayed unseen application checks ordered before related flashcards to prevent answer leakage.
- **Private Materials:** Upload PDF, DOCX, or TXT (5 files/collection, 15 MB, 20 rendered pages), magic-byte validation, selectable-text-first extraction (`pdfjs-dist`, `mammoth`) with pure-JS `pdf-lib` single-page slicing for optional OpenRouter OCR, partial usability when pages need review, hybrid retrieval with strict per-account ownership checks, and hard cascading deletion.

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ (tested on Node 26)
- `pnpm`

No local PostgreSQL or Docker installation is required for local dev or automated tests (embedded PGlite with `pgvector` is used automatically when `DATABASE_URL` is empty).

### 1. Install dependencies

```bash
pnpm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and supply your OpenRouter API key and model IDs:

```bash
cp .env.example .env.local
```

Required for live AI turns:
- `OPENROUTER_API_KEY` — your OpenRouter API key
- `OPENROUTER_DEFAULT_MODEL` or individual role models:
  - `OPENROUTER_MODEL_MAY`
  - `OPENROUTER_MODEL_JEV`
  - `OPENROUTER_MODEL_TUTOR`
  - `OPENROUTER_MODEL_INGEST`
- Optional: `OPENROUTER_MODEL_OCR` (for scanned PDF pages) and `OPENROUTER_MODEL_EMBEDDING` (for `pgvector` embeddings).

### 3. Run migrations & seed starter units

Migrations and starter-unit seeding (**Comparing fractions** and **Correlation vs. causation**) also run automatically on first DB initialization, or you can invoke them explicitly:

```bash
pnpm db:migrate
pnpm db:seed
```

### 4. Start the development server

```bash
pnpm dev
```

Open `http://localhost:3000` (redirects to `/today`).

## Verification & Testing

```bash
# TypeScript type checking
pnpm typecheck

# Unit, domain, DB migration/seed, ingestion, isolation, FSRS/clock, UI contract, and security audit tests
pnpm test

# Production build (Vercel target)
pnpm build

# End-to-end Playwright suite (desktop + mobile)
pnpm test:e2e
```

## Deploying to Vercel

1. Connect this repository to a Vercel project.
2. Provision a PostgreSQL database with `pgvector` enabled (e.g., Neon or Supabase Postgres) and set `DATABASE_URL`.
3. Set `AUTH_SECRET` (32+ random characters) and `CRON_SECRET`.
4. Set `OPENROUTER_API_KEY` and your chosen OpenRouter model IDs (`OPENROUTER_DEFAULT_MODEL` and/or `OPENROUTER_MODEL_MAY`, `OPENROUTER_MODEL_JEV`, `OPENROUTER_MODEL_TUTOR`, `OPENROUTER_MODEL_INGEST`, optional `OPENROUTER_MODEL_OCR` & `OPENROUTER_MODEL_EMBEDDING`).
5. Configure private object storage:
   - `STORAGE_PROVIDER=s3` with `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (private Cloudflare R2 or AWS S3 bucket). *(Note: `@vercel/blob@1.1.1` only supports public blob access, so Actily rejects `STORAGE_PROVIDER=vercel-blob` for private study documents.)*
6. Deploy — `vercel.json` automatically wires a daily `/api/jobs/process` Cron job (`0 3 * * *`, compatible with Vercel Hobby) as a retry safety net alongside Next.js `after()` asynchronous upload processing.

## Post-Launch Evaluation & Current Limitations

- **Vercel upload body size limit:** Actily validates up to 15 MB per file on the server, while Vercel Serverless Route Handlers cap direct request bodies at 4.5 MB. For files between 4.5 MB and 15 MB on Vercel, upgrade `/api/sources/upload` to issue direct-to-S3 presigned upload URLs.

- **Live provider verification:** Automated CI/local tests use an explicitly opted-in deterministic test harness (`ACTILY_TEST_AI_MODE=deterministic`, disabled in production) and mocked OpenRouter HTTP responses; verify your chosen OpenRouter model IDs with a live key before public launch.
- **Serverless OCR limits:** Scanned PDF pages rely on `OPENROUTER_MODEL_OCR` via OpenRouter PDF file input rather than a native Tesseract binary so deployment stays compatible with Vercel Serverless. Pages without OCR or with uncertain formulas are flagged `needs_review` while valid pages remain usable.
- **Reminders:** v1 stores `reminderOptIn` preferences and surfaces in-app banners on Today and Review; outbound email/push delivery is deferred behind a replaceable adapter.
- **Post-launch metrics:** Track eligible, returning, assessable, assisted, and independently successful delayed-check learners separately, and audit Jev's decisions against human rubrics before claiming learning-effectiveness outcomes.
