"use client";

import { BookOpen, LogOut, MessagesSquare, Pause, PenLine, Play, SkipForward } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EvidenceBadges } from "@/components/ui/EvidenceBadges";
import { LoadView, useAction } from "@/components/ui/LoadView";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, ApiClientError, type StudySessionDetailsDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import type { SessionStatus, StudyMode } from "@/lib/types/domain";
import { ExplorePanel } from "./ExplorePanel";
import { PracticePanel, type PracticeResult } from "./PracticePanel";
import { sessionHref } from "./sessionHref";
import { TeachPanel } from "./TeachPanel";
import { useSessionDraft } from "./useSessionDraft";

export function StudyWorkspace({ objectiveId, sessionId }: { objectiveId: string; sessionId?: string }) {
  const load = useCallback(async () => {
    if (!sessionId) return api.startSession({ objectiveId });
    const data = await api.getSession(encodeURIComponent(sessionId));
    if (data.session.status === "paused") {
      const { session } = await api.updateSessionStatus(data.session.id, { status: "active" });
      return { ...data, session };
    }
    return data;
  }, [objectiveId, sessionId]);
  return <LoadView load={load}>{(data) => <Workspace key={data.session.id} initial={data} />}</LoadView>;
}

const modes = [["explore", BookOpen], ["teach", MessagesSquare], ["practice", PenLine]] as const;

function Workspace({ initial }: { initial: StudySessionDetailsDto }) {
  const router = useRouter();
  const [details, setDetails] = useState(initial);
  const { session, objective, activeItem: item, exposures } = details;
  const delayed = session.sessionType === "delayed_check";
  const draft = useSessionDraft(initial.session);
  const mode = delayed ? "practice" : draft.activeMode;
  const [hint, setHint] = useState<Awaited<ReturnType<typeof api.revealHint>>>();
  const [result, setResult] = useState<PracticeResult>();
  const [labeledId, setLabeledId] = useState<string>();
  const labeled = !!item && item.id === labeledId;
  const [exhausted, setExhausted] = useState(false);
  const seen = useRef(new Set<string>());
  const controls = useAction();
  const send = useAction();
  const pending = controls.pending || send.pending;
  const assisted = exposures.some((entry) => entry.practiceItemId === item?.id && entry.assisted);
  const hintText = hint && hint.practiceItemId === item?.id ? hint.hintText : assisted ? item?.hintText ?? undefined : undefined;
  const delayedPracticeTurns = details.turns.filter(
    (turn) =>
      turn.role === "learner" &&
      turn.mode === "practice" &&
      details.decisions.some((decision) => decision.learnerTurnId === turn.id),
  );
  const finished =
    delayed &&
    (details.evidence.retentionState !== "not_attempted" || delayedPracticeTurns.length >= 2);
  const closed = session.status === "completed" || session.status === "exited" || finished;
  const StatusIcon = session.status === "paused" ? Play : Pause;

  function switchMode(activeMode: StudyMode) {
    if (pending || delayed || mode === activeMode) return;
    send.clearError();
    controls.clearError();
    draft.change({ activeMode });
  }

  async function updateStatus(status: SessionStatus) {
    await draft.flush();
    const response = await api.updateSessionStatus(session.id, { status, activeMode: mode });
    setDetails((prev) => ({ ...prev, session: response.session }));
    if (status === "exited") router.push(delayed ? "/review" : "/today");
  }

  async function nextProblem() {
    send.clearError();
    await draft.flush();
    if (delayed) {
      // Never replace a reserved delayed item with a normal practice question.
      const regular = await api.startSession({ objectiveId: objective.id, mode: "practice", forceNew: true });
      await api.getNextPracticeItem(regular.session.id);
      router.push(sessionHref(regular.session));
      return;
    }
    if (item) seen.current.add(item.id);
    const next = await api.getNextPracticeItem(session.id, [...seen.current]);
    const nextItem = next.item;
    setExhausted(!nextItem);
    if (!nextItem) return;
    setLabeledId(next.isLabeledFallbackPractice ? nextItem.id : undefined);
    setHint(undefined);
    setResult(undefined);
    setDetails((prev) => ({
      ...prev, activeItem: nextItem, session: { ...prev.session, activePracticeItemId: nextItem.id },
    }));
  }

  function skip() {
    void controls.run(async () => {
      if (delayed) return updateStatus("exited");
      await draft.flush();
      await api.updateSessionStatus(session.id, { status: "active", activeMode: "practice" });
      draft.change({ activeMode: "practice" });
      await nextProblem();
    });
  }

  const needsQuestion = !delayed && (!item || item.itemType === "teach_seed") && !labeled;
  useEffect(() => {
    if (mode === "practice" && session.status === "active" && needsQuestion && !exhausted && !pending && !controls.error) {
      void controls.run(nextProblem);
    }
  }, [mode, session.status, needsQuestion, exhausted, pending, controls.error]);

  function help() {
    if (!item || (mode === "teach" && assisted)) {
      switchMode("explore");
      return;
    }
    void controls.run(async () => {
      const revealed = await api.revealHint(session.id, item.id);
      setHint(revealed);
      setDetails((prev) => ({
        ...prev,
        exposures: [
          ...prev.exposures.filter((entry) => entry.practiceItemId !== item.id),
          { practiceItemId: item.id, assisted: revealed.assisted, solutionRevealed: false, outcome: null },
        ],
      }));
    });
  }

  function submit() {
    const content = draft.draftText.trim();
    if (!content || pending || closed) return;
    void send.run(async () => {
      const key = await draft.beginAttempt(mode === "practice" ? item?.id : undefined);
      if (mode === "explore") {
        const reply = await api.submitExplore(session.id, content, draft.selectedPassageId, key);
        setDetails((prev) => ({
          ...prev, turns: [...prev.turns, reply.learnerTurn, reply.tutorTurn],
        }));
      } else if (mode === "teach") {
        const reply = await api.submitTeach(session.id, content, key);
        if (reply.mayTurn.role !== "may") {
          // A replay can contain just the learner's turn if generation was interrupted.
          throw new ApiClientError(503, "AI_UNAVAILABLE", t("app.aiUnavailableTitle"));
        }
        // Only the session endpoint includes the updated flaw flag and active item.
        const updated = await api.getSession(session.id);
        if (updated.activeItem?.id !== item?.id) {
          setResult(undefined);
          setExhausted(false);
        }
        setDetails(updated);
      } else if (item) {
        const response = await api.submitPractice(session.id, item.id, content, key);
        setResult(response);
        setDetails((prev) => ({
          ...prev, evidence: response.evidence,
          turns: [...prev.turns.filter((turn) => turn.id !== response.learnerTurn.id), response.learnerTurn],
          decisions: response.decision ? [...prev.decisions, response.decision] : prev.decisions,
        }));
        if (response.deterministicFallback) {
          draft.change({ draftText: "" });
          return;
        }
      }
      draft.submitted();
      if (delayed) await controls.run(() => updateStatus("completed"));
    });
  }

  const composer = { draft, pending, submit, error: send.error };
  const showPanel = session.status === "active" || finished;

  return (
    <div className="space-y-3 sm:space-y-5 lg:[&_:focus]:scroll-mt-64">
      <header className="space-y-2 border-b border-hairline bg-paper pb-3 sm:space-y-4 sm:pb-5 lg:top-0 lg:z-10 lg:pt-3 lg:[@media(min-height:42rem)]:sticky">
        <div className="flex flex-wrap items-center justify-between gap-x-6 sm:gap-y-2">
          <div className="min-w-0 flex-auto">
            <div className="mb-1 flex flex-wrap items-center gap-3">
              <span className="eyebrow text-brand">{t(delayed ? "today.delayedSession" : "nav.study")}</span>
              <span className="badge bg-sage text-brand-deep" role="status">
                {t(`study.status.${finished ? "completed" : session.status}`)}
              </span>
            </div>
            <h1 className="text-[2.125rem] sm:text-[2.5rem]">{objective.title}</h1>
          </div>
          {!closed && <div className="flex flex-wrap gap-x-4 gap-y-2">
            <button className="text-action" disabled={pending} onClick={() => void controls.run(() =>
                updateStatus(session.status === "paused" ? "active" : "paused"))}>
              <StatusIcon size={16} aria-hidden />{t(session.status === "paused" ? "today.resumeCta" : "study.pause")}
            </button>
            <button className="text-action" disabled={pending || session.status === "paused"} onClick={skip}>
              <SkipForward size={16} aria-hidden />{t("study.skip")}
            </button>
            <button className="text-action" disabled={pending} onClick={() => void controls.run(() => updateStatus("exited"))}>
              <LogOut size={16} aria-hidden />{t("study.exit")}
            </button>
          </div>}
        </div>
        <div className="max-sm:[&_dl]:grid max-sm:[&_dl]:grid-cols-2 max-sm:[&_dl]:gap-y-2">
          <EvidenceBadges evidence={details.evidence} />
        </div>
      </header>
      {session.unresolvedFlawedExampleJson &&
        <StatusBanner variant="warning">{t("study.teach.unresolvedFlawNotice")}</StatusBanner>}
      {controls.error != null && <ErrorBanner error={controls.error} onRetry={needsQuestion && mode === "practice"
        ? () => void controls.run(nextProblem) : undefined} />}
      {session.status === "paused" && <StatusBanner>{t("study.paused")}</StatusBanner>}
      {!showPanel && <Link className="outline-action" href={delayed ? "/review" : "/today"}>
        {t(delayed ? "today.openReviewCta" : "nav.today")}
      </Link>}
      {showPanel && <>
        {!delayed && <div role="group" aria-label={t("study.switcher")}
          className="grid max-w-xl grid-cols-3 gap-1 rounded-xl bg-rail p-1">
          {modes.map(([name, Icon]) => (
            <button key={name} aria-pressed={mode === name} disabled={pending} onClick={() => switchMode(name)}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg font-semibold text-muted hover:bg-sage aria-pressed:bg-brand aria-pressed:text-white">
              <Icon aria-hidden size={18} className="hidden sm:block" />{t(`study.modes.${name}`)}
            </button>
          ))}
        </div>}
        {mode === "explore" && <ExplorePanel details={details} {...composer} />}
        {mode === "teach" && <TeachPanel details={details} {...composer} hint={hintText} assisted={assisted} help={help} />}
        {mode === "practice" && (needsQuestion ? controls.error == null && (exhausted ?
          <StatusBanner onRetry={() => void controls.run(nextProblem)}>{t("study.practice.noItems")}</StatusBanner> :
          <p role="status">{t("app.loading")}</p>) :
          <PracticePanel details={details} {...composer} result={result} hint={hintText}
            assisted={assisted} reveal={help} labeled={labeled} exhausted={exhausted}
            next={() => void controls.run(nextProblem)} />)}
      </>}
    </div>
  );
}
