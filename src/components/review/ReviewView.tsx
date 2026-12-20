"use client";

import { CalendarClock, History, Inbox, Layers3 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/shell/AppShell";
import { sessionHref } from "@/components/study/sessionHref";
import { LoadView, useAction } from "@/components/ui/LoadView";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type FlashcardDto, type ReviewQueueDto } from "@/lib/api-client";
import { formatLocalDate, formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Flashcard, FlashcardDialog, type CardDialog, type Mutate } from "./Flashcard";

export function ReviewView() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  return (
    <LoadView load={api.getReviewQueue}>{(data) =>
      <ReviewQueue initial={data} refreshUser={refreshUser} navigate={(href) => router.push(href)} />}
    </LoadView>
  );
}

export function ReviewQueue({ initial, refreshUser, navigate }: {
  initial: ReviewQueueDto;
  refreshUser: () => Promise<void>;
  navigate: (href: string) => void;
}) {
  const [queue, setQueue] = useState(initial);
  const [dialog, setDialog] = useState<CardDialog | null>(null);
  const [stale, setStale] = useState(false);
  const { pending, run, error, clearError } = useAction();
  const { dueDelayedTasks, upcomingDelayedTasks, dueCards, suggestedCards, user } = queue;
  const gatedObjectives = new Set(dueDelayedTasks.map((task) => task.objectiveId));
  const gated = (card: FlashcardDto) => !!card.gatedByDelayedTaskId || gatedObjectives.has(card.objectiveId);

  async function refreshQueue() {
    setStale(true);
    setQueue(await api.getReviewQueue());
    setStale(false);
  }
  const mutate: Mutate = (action) => void run(async () => {
    await action();
    setDialog(null);
    await refreshQueue();
  });

  function renderCard(card: FlashcardDto) {
    return <Flashcard key={card.id} card={card} gated={gated(card)} pending={pending || stale}
      open={(next) => { clearError(); setDialog(next); }} mutate={mutate} />;
  }

  return (
    <div className="space-y-7 xl:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1>{t("review.heading")}</h1>
        <label className="flex min-h-11 items-center gap-2.5 font-semibold text-brand-deep">
          <input type="checkbox" className="size-5" checked={user.reminderOptIn} disabled={pending || stale}
            onChange={(event) => {
              const reminderOptIn = event.target.checked;
              void run(async () => {
                const updated = await api.updatePreferences({ reminderOptIn });
                setQueue({ ...queue, user: updated.user });
                await refreshUser();
              });
            }} />
          {t("review.remindersLabel")}
        </label>
      </div>
      {user.reminderOptIn && dueDelayedTasks.length + dueCards.length > 0 &&
        <StatusBanner>{t("today.reviewReminder")}</StatusBanner>}
      {pending && <p className="sr-only" role="status">{t("app.loading")}</p>}
      {!dialog && error != null && <ErrorBanner error={error} onRetry={stale ? () => void run(refreshQueue) : undefined} />}
      <section aria-labelledby="delayed-heading" className="panel">
        <div className="rounded-t-2xl bg-sage p-5 text-brand-deep sm:px-6">
          <p className="eyebrow mb-2 flex items-center gap-2"><History size={17} aria-hidden />{t("review.delay")}</p>
          <h2 id="delayed-heading">{t("review.delayedHeading")}</h2>
          <p className="mt-2 max-w-[68ch]">{t("review.delayedSubtitle")}</p>
        </div>
        <div className="divide-y divide-hairline px-5 sm:px-6">
          {!dueDelayedTasks.length && <p className="py-5 text-muted">{t("review.emptyDelayed")}</p>}
          {dueDelayedTasks.map((task, index) => (
            <article key={task.id} className="flex flex-wrap items-center justify-between gap-4 py-5">
              <div>
                <p className="badge mb-2 bg-help-bg text-help">{t("review.due")}</p>
                <h3>{task.objectiveTitle}</h3>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button className={index ? "outline-action" : "action"} disabled={pending || stale}
                  onClick={() => void run(async () => {
                    const { session } = await api.startDelayedCheck(task.id);
                    navigate(sessionHref(session));
                  })}>{t("review.startDelayedCta")}</button>
                {[1, 3].map((days) => <button key={days} className="text-action" disabled={pending || stale}
                  onClick={() => mutate(() => api.snoozeDelayedCheck(task.id, days))}>
                  {t(days === 1 ? "review.snooze1Day" : "review.snooze3Days")}
                </button>)}
              </div>
            </article>
          ))}
          {upcomingDelayedTasks.length > 0 && <div className="space-y-2 py-5">
            <h3 className="eyebrow flex items-center gap-2 text-muted"><CalendarClock size={17} aria-hidden />{t("review.upcoming")}</h3>
            {upcomingDelayedTasks.map((task) => {
              const date = task.snoozedUntil || task.scheduledFor;
              return <p key={task.id} className="flex flex-wrap justify-between gap-x-3">
                {task.objectiveTitle}<time className="text-muted tabular-nums" dateTime={date}>{formatLocalDate(date)}</time>
              </p>;
            })}
          </div>}
        </div>
      </section>
      {([
        ["cardsHeading", Layers3, dueCards, "emptyCards"],
        ["suggestionsHeading", Inbox, suggestedCards, "emptySuggestions"],
      ] as const).map(([name, Icon, cards, empty]) => (
        <section key={name} aria-labelledby={name}>
          <h2 id={name} className="mb-4 flex items-center gap-3">
            <Icon aria-hidden size={22} className="text-brand" />
            {t(`review.${name}`)}
            <span className="badge bg-sage font-sans text-brand-deep tabular-nums" aria-live="polite">{formatLocalNumber(cards.length)}</span>
          </h2>
          {cards.length ? <div className="grid gap-4 md:grid-cols-2">{cards.map(renderCard)}</div> :
            <p className="panel p-5 text-muted">{t(`review.${empty}`)}</p>}
        </section>
      ))}
      {dialog && !gated(dialog.card) && <FlashcardDialog dialog={dialog}
        targets={[...dueCards, ...suggestedCards].filter((other) => other.id !== dialog.card.id && !gated(other))}
        pending={pending} error={error} mutate={mutate} dismiss={() => { clearError(); setDialog(null); }} />}
    </div>
  );
}
