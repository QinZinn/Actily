"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { t } from "@/lib/i18n";

export function LoadView<T>({ load, children }: {
  load: () => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    // Let Strict Mode finish its cleanup before starting a session.
    async function start() {
      if (!active) return;
      try {
        const result = await load();
        if (active) setData(result);
      } catch (err) {
        if (active) setError(err);
      }
    }
    queueMicrotask(start);
    return () => { active = false; };
  }, [load, attempt]);

  if (error != null) return <ErrorBanner error={error} onRetry={() => {
    setError(null);
    setAttempt((n) => n + 1);
  }} />;
  return data == null ? <p role="status">{t("app.loading")}</p> : children(data);
}

export function useAction() {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function run(work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err);
    } finally {
      locked.current = false;
      setPending(false);
    }
  }

  return { pending, error, run, clearError: () => setError(null) };
}
