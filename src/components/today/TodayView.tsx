"use client";

import {
  ArrowRight, Bookmark, CalendarDays, CheckCircle2, CircleDashed, CloudUpload,
  Compass, History, Layers3, Signpost, Upload, UserRound,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/shell/AppShell";
import { StarterUnits } from "@/components/ui/StarterUnits";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type TodayResponseDto } from "@/lib/api-client";
import { formatLocalDate, formatLocalDateTime, formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";

function QuickStart() {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [invalid, setInvalid] = useState(false);

  async function start() {
    if (topic.trim().length < 2) {
      setInvalid(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const { objective } = await api.startFromTopic(topic.trim());
      router.push(`/study/${encodeURIComponent(objective.slug)}`);
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel px-5 pt-5 pb-3 xl:px-6 xl:pt-6">
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); void start(); }}>
        <h2 className="mb-4 text-[1.625rem]">
          <label htmlFor="topic">{t("today.heroQuestion")}</label>
        </h2>
        <div className="flex items-center rounded-xl border border-control bg-white p-1">
          <input id="topic" name="topic" type="text" required maxLength={200} value={topic}
            aria-invalid={invalid} aria-describedby={invalid ? "topic-error" : undefined}
            readOnly={pending} placeholder={t("today.topicPlaceholder")}
            className="h-11 w-full flex-1 rounded-lg px-2.5 focus-visible:-outline-offset-2"
            onChange={(event) => { setTopic(event.target.value); setInvalid(false); setError(null); }} />
          <button className="action size-11 shrink-0 px-0" disabled={pending} type="submit"
            title={t("today.startTopicCta")} aria-label={t("today.startTopicCta")}>
            <ArrowRight size={21} aria-hidden />
          </button>
        </div>
        {invalid && <p role="alert" id="topic-error" className="mt-2 text-danger">{t("today.topicLength")}</p>}
        {pending && <p className="mt-2" role="status">{t("app.loading")}</p>}
        {error != null && <div className="mt-3">
          <ErrorBanner error={error} onRetry={start} aiMessage={t("today.topicUnavailable")} />
        </div>}
      </form>
      <Link className="text-action mt-2" href="/library"><Upload aria-hidden size={17} />{t("today.uploadShortcut")}</Link>
    </section>
  );
}

export function Recommendation({ data }: {
  data: Pick<TodayResponseDto, "recommendation" | "starterObjectives" | "lastSession">;
}) {
  const { recommendation: next, starterObjectives, lastSession } = data;
  const starter = starterObjectives.find((o) => o.id === next.objectiveId);
  const fresh = next.type === "start_objective" && starter && !lastSession;
  const cards = next.type === "review_cards";
  const cta = {
    start_objective: next.href === "/library" ? "today.chooseTopic" : "today.startObjective",
    review_cards: "today.openReviewCta",
    delayed_check: "review.startDelayedCta",
    resume_session: "today.resumeCta",
  }[next.type];
  const title = cards ? t("today.reviewCards") : next.type === "start_objective" && starter ? starter.title : next.title;
  const details = [
    [CheckCircle2, "text-independent", "whatDemonstrated", fresh ? t("today.freshStart") : next.demonstrated],
    [CircleDashed, "text-help", "whatUncertain", fresh ? t("today.firstExplanation") : next.uncertain],
    [Signpost, "text-blue-ink", "whyNext", cards ? t("today.reviewReason") : fresh ? t("today.firstReason") : next.reason],
  ] as const;

  return (
    <section aria-labelledby="next-heading" className="panel flex flex-col overflow-hidden">
      <div className="relative isolate flex flex-1 flex-col items-start justify-center overflow-hidden bg-sage px-5 py-6 sm:px-7 sm:py-7">
        <div aria-hidden className="landscape -z-10" />
        <h2 id="next-heading" className="eyebrow flex items-center gap-2 text-brand-deep">
          <Compass size={18} aria-hidden />{t("today.recommendedHeading")}
        </h2>
        <p className="mt-3 mb-6 max-w-[64%] font-serif text-[2rem] leading-[1.04] font-semibold tracking-tight text-balance text-brand-deep sm:text-[2.5rem] xl:text-[2.625rem]">
          {title}
        </p>
        <Link className="action gap-3 px-5" href={next.href}>{t(cta)}<ArrowRight size={18} aria-hidden /></Link>
      </div>
      <dl className="grid gap-4 px-5 py-5 sm:px-7 sm:py-6">
        {details.map(([Icon, color, key, value]) => (
          <div key={key} className="grid grid-cols-[1.25rem_1fr] gap-x-3">
            <dt className="col-span-2 grid grid-cols-subgrid items-center font-semibold">
              <Icon aria-hidden size={19} className={color} />{t(`today.${key}`)}
            </dt>
            <dd className="col-start-2 text-muted">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function DueReviews({ counts }: { counts: TodayResponseDto["dueCounts"] }) {
  return (
    <section className="panel flex flex-1 flex-col justify-center px-5 pt-5 pb-3 xl:px-6">
      <h2 className="mb-3 text-[1.625rem]">{t("today.dueReviewsHeading")}</h2>
      <dl className="divide-y divide-hairline">
        {([
          [History, "delayed", counts.delayedTasks],
          [Layers3, "cards", counts.flashcards],
        ] as const).map(([Icon, label, count]) => (
          <div key={label} className="flex items-center justify-between gap-2 py-2.5">
            <dt className="flex items-center gap-2.5 text-muted">
              <Icon aria-hidden size={18} />{t(`today.${label}`)}
            </dt>
            <dd className="font-semibold tabular-nums">{formatLocalNumber(count)}</dd>
          </div>
        ))}
      </dl>
      <Link className="text-action mt-1 self-start" href="/review">{t("today.openReviewCta")}<ArrowRight aria-hidden size={17} /></Link>
    </section>
  );
}

function LastSession({ data }: { data: TodayResponseDto }) {
  const { lastSession: session, recommendation, starterObjectives } = data;
  if (!session) return null;
  const starter = starterObjectives.find((o) => o.id === session.objectiveId);
  const delayed = session.sessionType === "delayed_check";
  const resumable = session.status === "active" || session.status === "paused";
  const href = delayed ? "/review" : recommendation.type === "resume_session"
    ? recommendation.href : `/study/${encodeURIComponent(starter?.slug ?? session.objectiveId)}`;
  return (
    <section className="panel flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
      <div>
        <h2 className="mb-2 flex items-center gap-2">
          <Bookmark size={21} aria-hidden className="text-brand" />
          {t(resumable ? "today.resumeHeading" : "today.lastSession")}
        </h2>
        <p className="text-muted">
          {starter && <strong>{starter.title} · </strong>}
          {t(delayed ? "today.delayedSession" : `study.modes.${session.activeMode}`)} · {" "}
          <time dateTime={session.updatedAt}>{formatLocalDateTime(session.updatedAt)}</time>
        </p>
      </div>
      <Link className="outline-action" href={href}>
        {t(delayed ? "today.openReviewCta" : resumable ? "today.resumeCta" : "today.revisit")}
        <ArrowRight size={17} aria-hidden />
      </Link>
    </section>
  );
}

export function TodayView() {
  const { user, openAuthModal } = useAuth();
  const [data, setData] = useState<TodayResponseDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    api.getToday().then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [attempt]);

  return (
    <div className="space-y-6 xl:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{t("nav.today")}</h1>
        <div className="flex items-center gap-2 text-[0.9375rem] font-medium text-muted sm:text-base">
          <CalendarDays aria-hidden size={18} />{formatLocalDate(new Date())}
        </div>
      </div>
      {error != null && <ErrorBanner error={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {!data && !error && <p role="status">{t("app.loading")}</p>}
      {data && (
        <>
          {user?.reminderOptIn && data.dueCounts.delayedTasks + data.dueCounts.flashcards > 0 && (
            <StatusBanner>{t("today.reviewReminder")}</StatusBanner>
          )}
          <div className="grid gap-5 md:grid-cols-[minmax(0,1.9fr)_minmax(17rem,1fr)] xl:gap-6">
            <Recommendation data={data} />
            <div className="flex min-w-0 flex-col gap-5 xl:gap-6">
              <QuickStart />
              <DueReviews counts={data.dueCounts} />
            </div>
          </div>
          <LastSession data={data} />
          <StarterUnits objectives={data.starterObjectives} />
          {user?.isGuest && (
            <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-hairline bg-rail p-5 sm:gap-4 sm:px-6">
              <UserRound size={22} aria-hidden className="self-start text-brand sm:mt-0.5" />
              <div className="min-w-0 flex-[1_1_65%]">
                <h2 className="mb-1 font-sans text-base font-semibold tracking-normal">{t("auth.guestNoticeTitle")}</h2>
                <p className="max-w-[70ch] text-[0.9375rem] text-muted">{t("auth.guestNoticeBody")}</p>
              </div>
              <button onClick={openAuthModal} className="text-action" aria-haspopup="dialog">
                <CloudUpload aria-hidden size={18} />{t("auth.syncAccountCta")}
              </button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
