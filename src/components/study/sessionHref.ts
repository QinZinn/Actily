import type { StudySessionDto } from "@/lib/api-client";

export function sessionHref(session: Pick<StudySessionDto, "objectiveId" | "id">) {
  return `/study/${encodeURIComponent(session.objectiveId)}?sessionId=${encodeURIComponent(session.id)}`;
}
