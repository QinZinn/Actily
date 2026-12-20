import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/server/db/client";
import { runMigrations } from "@/server/db/migrate";
import { seedStarterUnits } from "@/server/db/seed";
import { registerUser } from "@/server/auth/service";
import { ForbiddenError } from "@/server/auth/guards";
import { collections, objectives, passages, practiceItems, sources } from "@/server/db/schema";
import { LocalStorageProvider } from "@/server/storage/provider";
import { validateUploadFile } from "@/server/ingestion/validator";
import { extractDocumentPages } from "@/server/ingestion/extractor";
import { enqueueSourceIngestion, processPendingJobs } from "@/server/ingestion/pipeline";
import { retrieveRelevantPassages } from "@/server/ingestion/retrieval";
import {
  createCollectionFromTopic,
  deleteSourceCompletely,
  getAuthorizedSourceWithPassages,
} from "@/server/library/service";
import type { AiProvider } from "@/server/ai/provider";

function makeIngestTestAiProvider(): AiProvider {
  return {
    async completeChat(req) {
      if (req.role === "tutor") {
        const userText = String(req.messages[1].content);
        const match = userText.match(/PASSAGE_ID:\s*([a-z0-9-]+)/i);
        return {
          content: match
            ? `From your notes [passage:${match[1]}], mitochondria synthesize ATP via oxidative phosphorylation.`
            : "The source cannot answer this question.",
          modelId: "test/tutor",
        };
      }
      return { content: "ok", modelId: "test/chat" };
    },
    async completeJson<T>(req: Parameters<AiProvider["completeJson"]>[0]) {
      const userContent = String(req.messages[1].content);
      if (userContent.includes("VALIDATE_CANDIDATE_ITEMS")) {
        return {
          data: {
            supportedIndices: [0, 1, 2, 3],
          } as T,
          modelId: "test/ingest-validator",
          rawText: "{}",
        };
      }
      const data = {
        objectives: [
          {
            title: "Cellular ATP production",
            description: "Explain how mitochondria generate ATP in eukaryotic cells.",
            domain: "conceptual",
            keyIdeas: ["Oxidative phosphorylation creates ATP across the inner mitochondrial membrane"],
            commonErrors: ["Confusing glycolysis in the cytosol with mitochondrial ATP synthesis"],
            rubric: {
              version: "bio-v1",
              coreClaim: "Mitochondria produce ATP using an electrochemical proton gradient.",
              requiredConcepts: ["proton gradient", "ATP synthase", "oxidative phosphorylation"],
              acceptedAlternatives: ["Electron transport chain powers ATP synthesis"],
              commonMisconceptions: [],
              transferCriteria: "Predict what happens to ATP output if the proton gradient collapses.",
            },
            items: [
              {
                prompt: "Explain in your own words how mitochondria produce ATP.",
                itemType: "teach_seed",
                expectedReasoning: "Electron transport builds a proton gradient that drives ATP synthase.",
                acceptedAlternatives: ["Oxidative phosphorylation uses a proton gradient to make ATP."],
                hintText: "Review the section on the inner mitochondrial membrane.",
                isReservedForDelayed: false,
              },
              {
                prompt: "If a chemical uncoupler makes the inner mitochondrial membrane leaky to protons, what happens to ATP production?",
                itemType: "transfer",
                expectedReasoning: "ATP production drops sharply because the proton gradient dissipates.",
                acceptedAlternatives: ["Without the proton gradient, ATP synthase cannot drive phosphorylation."],
                hintText: "Think about what powers ATP synthase.",
                isReservedForDelayed: false,
              },
              {
                prompt: "Seven-day check: Why does oxygen deprivation halt mitochondrial oxidative phosphorylation?",
                itemType: "delayed_check",
                expectedReasoning: "Oxygen is the final electron acceptor; without it the chain stalls and the proton gradient fades.",
                acceptedAlternatives: ["No terminal electron acceptor stops proton pumping."],
                hintText: "Consider oxygen's role at the end of the electron transport chain.",
                isReservedForDelayed: true,
              },
              {
                prompt: "Follow-up delayed check: Distinguish substrate-level phosphorylation in glycolysis from mitochondrial ATP synthesis.",
                itemType: "delayed_check",
                expectedReasoning: "Glycolysis happens in the cytosol directly, while mitochondria rely on membrane proton gradients.",
                acceptedAlternatives: ["Different locations and mechanisms for phosphorylating ADP."],
                hintText: "Compare cytosol vs inner mitochondrial membrane.",
                isReservedForDelayed: true,
              },
            ],
          },
        ],
      };
      return { data: data as T, modelId: "test/ingest", rawText: JSON.stringify(data) };
    },
    async createEmbedding() {
      return null;
    },
    async extractOcrFromPdfPage() {
      return null;
    },
  };
}

describe("Task 5: Private storage, PDF/DOCX/TXT ingestion, cited retrieval, isolation & deletion", () => {
  it("enforces upload limits (5 files/collection, 15 MB, 20 pages) and rejects spoofed MIME types", async () => {
    const txtBuf = Buffer.from("Valid study notes", "utf8");

    expect(() =>
      validateUploadFile({
        collectionFileCount: 5,
        fileName: "sixth.txt",
        mimeType: "text/plain",
        buffer: txtBuf,
      }),
    ).toThrow(/5 files/i);

    const oversized = Buffer.alloc(15 * 1024 * 1024 + 10);
    expect(() =>
      validateUploadFile({
        collectionFileCount: 0,
        fileName: "huge.txt",
        mimeType: "text/plain",
        buffer: oversized,
      }),
    ).toThrow(/15 MB/i);

    expect(() =>
      validateUploadFile({
        collectionFileCount: 0,
        fileName: "fake.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("not actually a pdf", "utf8"),
      }),
    ).toThrow(/invalid|magic|PDF/i);

    // 21-page PDF rejected
    const bigPdf = await PDFDocument.create();
    for (let i = 0; i < 21; i++) {
      bigPdf.addPage();
    }
    const bigPdfBytes = Buffer.from(await bigPdf.save());
    await expect(
      extractDocumentPages("application/pdf", bigPdfBytes),
    ).rejects.toThrow(/20/);
  });

  it("extracts PDF selectable text and keeps valid pages usable when another page needs OCR review", async () => {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const page1 = pdfDoc.addPage([600, 400]);
    page1.drawText(
      "Page 1 selectable content: Mitochondria synthesize ATP through oxidative phosphorylation across the inner membrane.",
      { x: 40, y: 340, size: 12, font },
    );
    // Page 2 is blank (simulates scanned page with no selectable text and no OCR model configured)
    pdfDoc.addPage([600, 400]);
    const pdfBytes = Buffer.from(await pdfDoc.save());

    const extracted = await extractDocumentPages("application/pdf", pdfBytes);
    expect(extracted.pageCount).toBe(2);
    expect(extracted.pages[0].needsReview).toBe(false);
    expect(extracted.pages[0].text).toContain("Mitochondria");
    expect(extracted.pages[1].needsReview).toBe(true);
    expect(extracted.hasNeedsReview).toBe(true);
  });

  it("ingests a private document, verifies items, enforces cross-account isolation, and purges on delete", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "actily-storage-test-"));
    const storage = new LocalStorageProvider(tmpDir);
    const { db, close } = await createTestDb();
    try {
      await runMigrations(db);
      await seedStarterUnits(db);
      const userA = await registerUser(db, {
        email: "owner@example.com",
        password: "Password123!",
      });
      const userB = await registerUser(db, {
        email: "other@example.com",
        password: "Password123!",
      });

      const [colA] = await db
        .insert(collections)
        .values({
          ownerId: userA.id,
          title: "Cell Biology",
          description: "Private bio notes",
          isStarter: false,
        })
        .returning();

      const noteContent =
        "Section 1: Mitochondrial ATP Synthesis.\nMitochondria generate cellular energy (ATP) via oxidative phosphorylation using an electrochemical proton gradient across the inner mitochondrial membrane. Unique secret marker: ZEBRA-ATP-991.";
      const ai = makeIngestTestAiProvider();

      const { source } = await enqueueSourceIngestion(db, storage, {
        userId: userA.id,
        collectionId: colA.id,
        title: "Bio Notes",
        fileName: "bio-notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(noteContent, "utf8"),
      });
      expect(source.status).toBe("queued");

      const processed = await processPendingJobs(db, ai, storage, 5);
      expect(processed).toBe(1);

      const [updatedSource] = await db.select().from(sources).where(eq(sources.id, source.id));
      expect(updatedSource.status).toBe("ready");

      // Generated objectives & verified + reserved delayed items exist
      const generatedObjs = await db
        .select()
        .from(objectives)
        .where(eq(objectives.sourceId, source.id));
      expect(generatedObjs.length).toBeGreaterThanOrEqual(1);
      const generatedItems = await db
        .select()
        .from(practiceItems)
        .where(eq(practiceItems.objectiveId, generatedObjs[0].id));
      expect(generatedItems.filter((i) => i.validationStatus === "verified").length).toBeGreaterThanOrEqual(3);
      expect(generatedItems.filter((i) => i.isReservedForDelayed).length).toBeGreaterThanOrEqual(2);

      // Owner A retrieves cited passage cleanly
      const hitsA = await retrieveRelevantPassages(db, {
        userId: userA.id,
        collectionId: colA.id,
        query: "ZEBRA-ATP-991 oxidative phosphorylation",
        limit: 3,
      });
      expect(hitsA.length).toBeGreaterThanOrEqual(1);
      expect(hitsA[0].quote).toContain("ZEBRA-ATP-991");

      // Account B CANNOT access User A's source or retrieve its passages
      await expect(
        getAuthorizedSourceWithPassages(db, userB.id, source.id),
      ).rejects.toThrow(ForbiddenError);

      const hitsB = await retrieveRelevantPassages(db, {
        userId: userB.id,
        query: "ZEBRA-ATP-991 oxidative phosphorylation",
        limit: 5,
      });
      expect(hitsB.some((h) => h.quote.includes("ZEBRA-ATP-991"))).toBe(false);

      // Deleting the source removes storage object, passages, and future retrieval hits
      await deleteSourceCompletely(db, storage, userA.id, source.id);
      const remainingPassages = await db
        .select()
        .from(passages)
        .where(eq(passages.sourceId, source.id));
      expect(remainingPassages).toHaveLength(0);

      const hitsAfterDelete = await retrieveRelevantPassages(db, {
        userId: userA.id,
        query: "ZEBRA-ATP-991 oxidative phosphorylation",
        limit: 5,
      });
      expect(hitsAfterDelete.some((h) => h.quote.includes("ZEBRA-ATP-991"))).toBe(false);

      // Free-text topic creation matches starter unit or creates AI overview collection
      const matched = await createCollectionFromTopic(db, userA.id, "comparing fractions", ai);
      expect(matched.matchedExisting).toBe(true);
      expect(matched.objective.slug).toBe("compare-fractions");

      const created = await createCollectionFromTopic(db, userA.id, "Mitochondrial ATP production", ai);
      expect(created.matchedExisting).toBe(false);
      expect(created.collection.isAiOverviewOnly).toBe(true);
    } finally {
      await close();
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  });
});
