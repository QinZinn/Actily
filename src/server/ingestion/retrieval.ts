import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { ActilyDb } from "@/server/db/client";
import { collections, objectives, passages, sources } from "@/server/db/schema";
import type { CitationRef } from "@/lib/types/domain";
import type { AiProvider } from "@/server/ai/provider";
import { registerStudyServiceHooks } from "@/server/learning/study-service";

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function lexicalScore(query: string, searchText: string): number {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return 0;
  let score = 0;
  for (const token of tokens) {
    if (searchText.includes(token)) {
      score += token.length >= 5 ? 2 : 1;
    }
  }
  return score / tokens.length;
}

export async function retrieveRelevantPassages(
  db: ActilyDb,
  params: {
    userId: string;
    collectionId?: string | null;
    sourceId?: string | null;
    objectiveId?: string | null;
    query: string;
    limit?: number;
    aiProvider?: AiProvider;
  },
): Promise<CitationRef[]> {
  const limit = params.limit ?? 5;

  // Determine strictly authorized sources (owned by userId OR starter sources where ownerId IS NULL)
  let targetSourceId = params.sourceId ?? null;
  if (!targetSourceId && params.objectiveId) {
    const [obj] = await db
      .select()
      .from(objectives)
      .where(eq(objectives.id, params.objectiveId))
      .limit(1);
    if (obj && (obj.ownerId === null || obj.ownerId === params.userId)) {
      targetSourceId = obj.sourceId;
    } else if (obj) {
      return [];
    }
  }

  let authorizedSources = await db
    .select()
    .from(sources)
    .where(
      and(
        or(eq(sources.ownerId, params.userId), isNull(sources.ownerId)),
        ...(targetSourceId ? [eq(sources.id, targetSourceId)] : []),
        ...(params.collectionId ? [eq(sources.collectionId, params.collectionId)] : []),
      ),
    );

  // Double-check collection ownership for any starter/null-owner edge case
  if (params.collectionId) {
    const [col] = await db
      .select()
      .from(collections)
      .where(eq(collections.id, params.collectionId))
      .limit(1);
    if (!col || (!col.isStarter && col.ownerId !== params.userId)) {
      return [];
    }
  }

  if (authorizedSources.length === 0) return [];

  const sourceMap = new Map(authorizedSources.map((s) => [s.id, s]));
  const sourceIds = authorizedSources.map((s) => s.id);

  const candidatePassages = await db
    .select()
    .from(passages)
    .where(
      and(
        inArray(passages.sourceId, sourceIds),
        or(eq(passages.ownerId, params.userId), isNull(passages.ownerId)),
      ),
    );

  if (candidatePassages.length === 0) return [];

  const queryEmbedding = params.aiProvider
    ? await params.aiProvider.createEmbedding(params.query).catch(() => null)
    : null;

  const ranked = candidatePassages
    .map((p) => {
      const lex = lexicalScore(params.query, p.searchText || p.content.toLowerCase());
      const vec =
        queryEmbedding && p.embedding ? cosineSimilarity(queryEmbedding, p.embedding) * 3 : 0;
      const reviewPenalty = p.needsReview ? -0.25 : 0;
      return {
        passage: p,
        score: lex + vec + reviewPenalty,
      };
    })
    .filter((entry) => entry.score > 0 || Boolean(targetSourceId))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return ranked.map(({ passage }) => ({
    passageId: passage.id,
    sourceId: passage.sourceId,
    sourceTitle: sourceMap.get(passage.sourceId)?.title ?? "Study material",
    pageNumber: passage.pageNumber,
    sectionTitle: passage.sectionTitle,
    quote: passage.content,
    originalLanguage: passage.originalLanguage,
  }));
}

export function wireRetrievalHook(db: ActilyDb, aiProvider?: AiProvider): void {
  registerStudyServiceHooks({
    retrievePassages: (params) =>
      retrieveRelevantPassages(db, {
        userId: params.userId,
        objectiveId: params.objectiveId,
        sourceId: params.sourceId,
        query: params.query,
        limit: params.limit,
        aiProvider,
      }),
  });
}
