import { useEffect, useRef, useState } from "react";
import { api, createIdempotencyKey, type StudySessionDto } from "@/lib/api-client";
import type { StudyMode } from "@/lib/types/domain";

type Draft = {
  draftText: string;
  activeMode: StudyMode;
  syncedAt?: string;
  selectedPassageId?: string;
  attempt?: { key: string; mode: StudyMode; itemId?: string };
};

function prefix(userId: string) {
  return `actily:draft:${userId}:`;
}

export function removeUserDrafts(userId: string) {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix(userId))) localStorage.removeItem(key);
    }
  } catch { /* Browser storage may be disabled. */ }
}

function restore(key: string, session: StudySessionDto): Draft {
  try {
    const local = JSON.parse(localStorage.getItem(key) || "null") as Draft | null;
    if (local && typeof local.draftText === "string" && ["explore", "teach", "practice"].includes(local.activeMode)
      && (!local.syncedAt || local.syncedAt === session.updatedAt || local.draftText === session.draftText)
      && (session.sessionType !== "delayed_check" || local.activeMode === "practice")) {
      return local;
    }
  } catch { /* Use the server draft if the browser has no usable backup. */ }
  return { draftText: session.draftText, activeMode: session.activeMode };
}

export function useSessionDraft(session: StudySessionDto) {
  const key = prefix(session.userId) + session.id;
  const [draft, setDraft] = useState(() => restore(key, session));
  const latest = useRef(draft);
  const [status, setStatus] = useState<"saving" | "saved" | "failed" | "idle">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writes = useRef(Promise.resolve());

  function backup(value: Draft | null) {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch { /* Server autosave still works without localStorage. */ }
  }

  // Serialize writes so a slow save cannot overwrite a later edit or completed turn.
  function flush() {
    if (timer.current === undefined) return writes.current;
    clearTimeout(timer.current);
    timer.current = undefined;
    const snapshot = latest.current;
    writes.current = writes.current.then(async () => {
      try {
        const { draftText, activeMode } = snapshot;
        const { session: saved } = await api.saveDraft(session.id, { draftText, activeMode });
        if (latest.current !== snapshot) return;
        setStatus("saved");
        backup(draftText || snapshot.selectedPassageId ? { ...snapshot, syncedAt: saved.updatedAt } : null);
      } catch {
        if (latest.current === snapshot) setStatus("failed");
      }
    });
    return writes.current;
  }

  function change(patch: Partial<Draft>) {
    const current = latest.current;
    const value = { ...current, ...patch, syncedAt: undefined };
    if (current.draftText !== value.draftText || current.selectedPassageId !== value.selectedPassageId) {
      value.attempt = undefined;
    }
    latest.current = value;
    backup(value);
    setDraft(value);
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 500);
  }

  useEffect(() => {
    if (session.status === "active" &&
      (draft.draftText !== session.draftText || draft.activeMode !== session.activeMode)) {
      change(draft);
    }
    return () => clearTimeout(timer.current);
  }, []);

  async function beginAttempt(itemId?: string) {
    await flush();
    const current = latest.current;
    const attempt = current.attempt?.mode === current.activeMode && current.attempt.itemId === itemId
      ? current.attempt : { key: createIdempotencyKey(current.activeMode), mode: current.activeMode, itemId };
    latest.current = { ...current, attempt };
    backup(latest.current);
    return attempt.key;
  }

  function submitted() {
    const value = { draftText: "", activeMode: latest.current.activeMode };
    latest.current = value;
    setDraft(value);
    setStatus("idle");
    backup(null);
  }

  return { ...draft, status, change, flush, beginAttempt, submitted };
}
