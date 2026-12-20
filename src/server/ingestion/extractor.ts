import mammoth from "mammoth";
import { PDFDocument } from "pdf-lib";
import { BadRequestError } from "@/server/auth/guards";
import type { AiProvider } from "@/server/ai/provider";
import { MAX_RENDERED_PAGES, type SupportedMimeType } from "./validator";

export interface ExtractedPage {
  pageNumber: number;
  sectionTitle: string;
  text: string;
  needsReview: boolean;
  reviewReason: string | null;
  usedOcr: boolean;
}

export interface ExtractedDocument {
  pageCount: number;
  pages: ExtractedPage[];
  hasNeedsReview: boolean;
  usablePageCount: number;
}

function detectUncertainFormulaOrGarbledText(text: string): string | null {
  if (text.includes("[UNCERTAIN_FORMULA]")) {
    return "OCR flagged an uncertain formula that needs confirmation before grading.";
  }
  const replacementChars = (text.match(/\uFFFD/g) ?? []).length;
  if (replacementChars >= 3) {
    return "Unrecognized characters detected during text extraction—please review before grading.";
  }
  return null;
}

export async function extractDocumentPages(
  mimeType: SupportedMimeType,
  buffer: Buffer,
  aiProvider?: AiProvider,
): Promise<ExtractedDocument> {
  if (mimeType === "text/plain") {
    const raw = buffer.toString("utf8").replace(/\r\n/g, "\n").trim();
    const sections = splitTextIntoLogicalSections(raw);
    const pages: ExtractedPage[] = sections.map((sec, idx) => {
      const reviewReason = detectUncertainFormulaOrGarbledText(sec.text);
      return {
        pageNumber: idx + 1,
        sectionTitle: sec.title,
        text: sec.text,
        needsReview: Boolean(reviewReason),
        reviewReason,
        usedOcr: false,
      };
    });
    return summarizeExtracted(pages);
  }

  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const res = await mammoth.extractRawText({ buffer });
    const raw = (res.value || "").replace(/\r\n/g, "\n").trim();
    const sections = splitTextIntoLogicalSections(raw);
    if (sections.length > MAX_RENDERED_PAGES) {
      throw new BadRequestError(
        `Document exceeds the ${MAX_RENDERED_PAGES}-page limit.`,
        "PAGE_LIMIT_EXCEEDED",
      );
    }
    const pages: ExtractedPage[] = sections.map((sec, idx) => {
      const reviewReason = detectUncertainFormulaOrGarbledText(sec.text);
      return {
        pageNumber: idx + 1,
        sectionTitle: sec.title,
        text: sec.text,
        needsReview: Boolean(reviewReason) || sec.text.length < 15,
        reviewReason:
          reviewReason ??
          (sec.text.length < 15 ? "Section has minimal extracted text; please verify." : null),
        usedOcr: false,
      };
    });
    return summarizeExtracted(pages);
  }

  // PDF extraction: inspect page count with pdf-lib and selectable text per page with pdfjs-dist legacy build
  const pdfLibDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const totalPages = pdfLibDoc.getPageCount();
  if (totalPages > MAX_RENDERED_PAGES) {
    throw new BadRequestError(
      `PDF has ${totalPages} pages, which exceeds the ${MAX_RENDERED_PAGES}-page limit.`,
      "PAGE_LIMIT_EXCEEDED",
    );
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  });
  const pdfDocument = await loadingTask.promise;

  const pages: ExtractedPage[] = [];
  for (let p = 1; p <= totalPages; p++) {
    let text = "";
    try {
      const page = await pdfDocument.getPage(p);
      const content = await page.getTextContent();
      text = content.items
        .map((item) => ("str" in item ? String(item.str) : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    } catch {
      text = "";
    }

    let usedOcr = false;
    let needsReview = false;
    let reviewReason: string | null = null;

    if (text.length < 30) {
      // Low/no selectable text -> slice single page via pdf-lib and try optional OpenRouter OCR
      let ocrText: string | null = null;
      if (aiProvider) {
        try {
          const singlePageDoc = await PDFDocument.create();
          const [copied] = await singlePageDoc.copyPages(pdfLibDoc, [p - 1]);
          singlePageDoc.addPage(copied);
          const singleBytes = await singlePageDoc.save();
          ocrText = await aiProvider.extractOcrFromPdfPage(
            Buffer.from(singleBytes).toString("base64"),
            p,
          );
        } catch {
          ocrText = null;
        }
      }

      if (ocrText && ocrText.trim().length >= 20) {
        text = ocrText.trim();
        usedOcr = true;
        reviewReason = detectUncertainFormulaOrGarbledText(text);
        needsReview = Boolean(reviewReason);
      } else {
        needsReview = true;
        reviewReason =
          "No selectable text found on this page (scanned image or blank). Confirm text or configure OPENROUTER_MODEL_OCR before independent grading.";
        text = text || `[Page ${p}: requires text confirmation]`;
      }
    } else {
      reviewReason = detectUncertainFormulaOrGarbledText(text);
      needsReview = Boolean(reviewReason);
    }

    pages.push({
      pageNumber: p,
      sectionTitle: `Page ${p}`,
      text,
      needsReview,
      reviewReason,
      usedOcr,
    });
  }

  return summarizeExtracted(pages);
}

function summarizeExtracted(pages: ExtractedPage[]): ExtractedDocument {
  const usablePageCount = pages.filter((p) => !p.needsReview && p.text.trim().length > 0).length;
  return {
    pageCount: pages.length,
    pages,
    hasNeedsReview: pages.some((p) => p.needsReview),
    usablePageCount,
  };
}

function splitTextIntoLogicalSections(raw: string): Array<{ title: string; text: string }> {
  if (!raw) return [{ title: "Section 1", text: "" }];
  const paragraphs = raw
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: Array<{ title: string; text: string }> = [];
  let buffer = "";
  let currentTitle = "Section 1";
  let idx = 1;

  for (const para of paragraphs) {
    const firstLine = para.split("\n")[0].trim();
    const looksLikeHeading =
      firstLine.length <= 90 &&
      (/^(#{1,4}\s+|section\s+\d+|chapter\s+\d+|\d+\.\s+)/i.test(firstLine) ||
        firstLine.endsWith(":"));

    if (looksLikeHeading && buffer.length > 0) {
      chunks.push({ title: currentTitle, text: buffer.trim() });
      buffer = para;
      idx++;
      currentTitle = firstLine.replace(/^#+\s*/, "").slice(0, 80) || `Section ${idx}`;
    } else if ((buffer + "\n\n" + para).length > 1800 && buffer.length > 0) {
      chunks.push({ title: currentTitle, text: buffer.trim() });
      buffer = para;
      idx++;
      currentTitle = `Section ${idx}`;
    } else {
      if (buffer.length === 0 && looksLikeHeading) {
        currentTitle = firstLine.replace(/^#+\s*/, "").slice(0, 80);
      }
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim()) {
    chunks.push({ title: currentTitle, text: buffer.trim() });
  }
  return chunks.length > 0 ? chunks : [{ title: "Section 1", text: raw }];
}
