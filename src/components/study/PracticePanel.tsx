import { ArrowRight, Lightbulb } from "lucide-react";
import Link from "next/link";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import type { api, StudySessionDetailsDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import { Composer, type ComposerProps } from "./Composer";

export type PracticeResult = Awaited<ReturnType<typeof api.submitPractice>>;

export function PracticePanel({ details, result, labeled, assisted, hint, reveal, next, exhausted, ...composer }: ComposerProps & {
  details: StudySessionDetailsDto;
  result?: PracticeResult;
  labeled: boolean;
  assisted: boolean;
  hint?: string;
  reveal: () => void;
  next: () => void;
  exhausted: boolean;
}) {
  const { session, activeItem: item, turns, decisions } = details;
  const delayed = session.sessionType === "delayed_check";
  const last = turns.findLast((turn) => turn.role === "learner" && turn.mode === "practice" && turn.practiceItemId === item?.id);
  const decision = decisions.find((entry) => entry.learnerTurnId === last?.id);
  const fallback = result?.deterministicFallback === true ||
    (details.objective.domain === "math_fractions" && last && !decision && (!result || result.idempotentReplay));
  const finished = delayed && !!decision;

  return (
    <section className="panel space-y-5 p-5 sm:p-7" aria-labelledby="practice-title">
      <h2 id="practice-title">{t(delayed ? "today.delayedSession" : "study.practice.heading")}</h2>
      {item && (
        <>
          {(item.validationStatus !== "verified" || labeled) &&
            <span className="badge bg-help-bg text-help">{t("study.practice.unverifiedPracticeBadge")}</span>}
          <p className="rounded-xl bg-wash p-4 text-lg leading-relaxed whitespace-pre-wrap sm:p-5" dir="auto">{item.prompt}</p>
          <div className="space-y-3" aria-live="polite">
            {last && <div className="space-y-2">
              <p className="font-semibold">{t("study.practice.label")}</p>
              <p className="whitespace-pre-wrap text-muted" dir="auto">{last.content}</p>
              {decision?.reason && <StatusBanner title={t("study.reason")}>{decision.reason}</StatusBanner>}
              {fallback && <StatusBanner variant="warning" title={t("study.practice.deterministicFallbackNotice")}>
                {result?.verifierResult.notes}
              </StatusBanner>}
            </div>}
            {assisted && <StatusBanner variant="warning" title={t("study.practice.assistedNotice")}>{hint}</StatusBanner>}
          </div>
          {!finished && (!assisted || !hint) && <button className="text-action text-left" disabled={composer.pending} onClick={reveal}>
            <Lightbulb aria-hidden size={18} />{t("study.practice.hintCta")}
          </button>}
          {!finished && <Composer {...composer} />}
          {finished && <Link href="/review" className="action">{t("today.openReviewCta")}<ArrowRight size={18} aria-hidden /></Link>}
        </>
      )}
      {exhausted && <StatusBanner>{t("study.practice.noItems")}</StatusBanner>}
      {(!item || finished) && composer.error != null && <ErrorBanner error={composer.error} />}
      {(!item || assisted || last) && (!delayed || assisted) &&
        <button className="outline-action" disabled={composer.pending} onClick={next}>
          {t("study.practice.nextUnseenCta")}<ArrowRight size={17} aria-hidden />
        </button>}
    </section>
  );
}
