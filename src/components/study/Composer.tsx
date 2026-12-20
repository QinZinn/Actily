import { Send } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { useSessionDraft } from "./useSessionDraft";

export type ComposerProps = {
  draft: ReturnType<typeof useSessionDraft>;
  pending: boolean;
  error: unknown;
  submit: () => void;
};

export function focusComposer() {
  document.getElementById("study-response")?.focus();
}

export function Composer({ draft, pending, error, submit, children }: ComposerProps & { children?: ReactNode }) {
  const { draftText, activeMode: mode, status } = draft;
  const [placeholder, submitKey] = {
    teach: ["replyPlaceholder", "sendCta"],
    explore: ["askPlaceholder", "askCta"],
    practice: ["answerPlaceholder", "submitCta"],
  }[mode];
  const limit = mode === "explore" ? 4000 : 8000;
  const over = draftText.length > limit;
  const disabled = pending || !draftText.trim() || over;

  return (
    <form className="space-y-2 border-t border-hairline pt-3 sm:space-y-3 sm:pt-4"
      onSubmit={(event) => { event.preventDefault(); if (!disabled) submit(); }}>
      {children}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="study-response" className="font-semibold">{t(`study.${mode}.label`)}</label>
        <span className="text-sm text-muted" aria-live="polite">
          {pending ? t("app.loading") : status === "saving" ? t("study.draftSaving") :
            status === "saved" && t("study.draftSaved")}
        </span>
      </div>
      <textarea id="study-response" className="field resize-y sm:min-h-28" rows={3}
        placeholder={t(`study.${mode}.${placeholder}`)} value={draftText} dir="auto" readOnly={pending}
        required maxLength={limit} aria-invalid={over} aria-describedby={over ? "response-error" : undefined}
        onChange={(event) => draft.change({ draftText: event.target.value })} />
      {over && <p id="response-error" role="alert" className="text-danger">
        {t("study.limit", "en", { limit: formatLocalNumber(limit) })}
      </p>}
      {status === "failed" && <div role="status" className="text-help">
        {t("study.draftFailed")} <button className="text-action" type="button" disabled={pending}
          onClick={() => draft.change({})}>{t("app.retry")}</button>
      </div>}
      {error != null && <ErrorBanner error={error} onRetry={disabled ? undefined : submit} />}
      <button type="submit" disabled={disabled} className="action w-full sm:w-auto">
        {t(`study.${mode}.${submitKey}`)}<Send aria-hidden size={17} />
      </button>
    </form>
  );
}
