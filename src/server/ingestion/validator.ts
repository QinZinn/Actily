import { BadRequestError } from "@/server/auth/guards";

export const MAX_FILES_PER_COLLECTION = 5;
export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_RENDERED_PAGES = 20;

export type SupportedMimeType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "text/plain";

const EXTENSION_TO_MIME: Record<string, SupportedMimeType> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
};

export function normalizeAndValidateMime(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): SupportedMimeType {
  const lowerName = fileName.toLowerCase();
  const ext = Object.keys(EXTENSION_TO_MIME).find((e) => lowerName.endsWith(e));
  const resolved: SupportedMimeType | undefined =
    mimeType === "application/pdf" ||
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "text/plain"
      ? mimeType
      : ext
        ? EXTENSION_TO_MIME[ext]
        : undefined;

  if (!resolved) {
    throw new BadRequestError(
      "Unsupported file format. Please upload a PDF, DOCX, or TXT file.",
      "UNSUPPORTED_FILE_TYPE",
    );
  }

  // Magic byte validation
  if (resolved === "application/pdf") {
    const header = buffer.subarray(0, 5).toString("ascii");
    if (!header.startsWith("%PDF-")) {
      throw new BadRequestError(
        "Invalid PDF file: file signature does not match PDF format.",
        "INVALID_FILE_SIGNATURE",
      );
    }
  } else if (
    resolved === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05);
    if (!isZip) {
      throw new BadRequestError(
        "Invalid DOCX file: file signature does not match DOCX/ZIP format.",
        "INVALID_FILE_SIGNATURE",
      );
    }
  } else {
    // TXT must not contain null bytes (binary spoof check)
    if (buffer.includes(0x00)) {
      throw new BadRequestError(
        "Invalid TXT file: binary content detected.",
        "INVALID_FILE_SIGNATURE",
      );
    }
  }

  return resolved;
}

export function validateUploadFile(params: {
  collectionFileCount: number;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): { mimeType: SupportedMimeType; sizeBytes: number } {
  if (params.collectionFileCount >= MAX_FILES_PER_COLLECTION) {
    throw new BadRequestError(
      `Collection limit reached: maximum ${MAX_FILES_PER_COLLECTION} files per collection.`,
      "COLLECTION_FILE_LIMIT",
    );
  }
  if (params.buffer.length === 0) {
    throw new BadRequestError("Uploaded file is empty.", "EMPTY_FILE");
  }
  if (params.buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new BadRequestError(
      "File exceeds the 15 MB per-file size limit.",
      "FILE_TOO_LARGE",
    );
  }

  const mimeType = normalizeAndValidateMime(
    params.fileName,
    params.mimeType,
    params.buffer,
  );

  return { mimeType, sizeBytes: params.buffer.length };
}
