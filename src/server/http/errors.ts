import { NextResponse } from "next/server";
import { ZodError } from "zod";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServerConfigError,
  UnauthorizedError,
} from "@/server/auth/guards";

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        code: "VALIDATION_ERROR",
        message: "Invalid request payload.",
        issues: err.issues,
      },
      { status: 400 },
    );
  }
  if (err instanceof BadRequestError) {
    return NextResponse.json(
      { code: err.code, message: err.message },
      { status: err.status },
    );
  }
  if (err instanceof UnauthorizedError) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: err.message },
      { status: err.status },
    );
  }
  if (err instanceof ForbiddenError) {
    return NextResponse.json(
      { code: "FORBIDDEN", message: err.message },
      { status: err.status },
    );
  }
  if (err instanceof NotFoundError) {
    return NextResponse.json(
      { code: "NOT_FOUND", message: err.message },
      { status: err.status },
    );
  }
  if (err instanceof ServerConfigError) {
    return NextResponse.json(
      { code: err.code, message: err.message },
      { status: err.status },
    );
  }
  if (
    err instanceof Error &&
    (err.name === "AiConfigurationError" || err.name === "AiProviderUnavailableError")
  ) {
    return NextResponse.json(
      {
        code: "AI_UNAVAILABLE",
        message: err.message,
      },
      { status: 503 },
    );
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    { code: "INTERNAL_ERROR", message: "An unexpected server error occurred." },
    { status: 500 },
  );
}
