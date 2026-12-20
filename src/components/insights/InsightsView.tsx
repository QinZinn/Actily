"use client";

import { ArrowRight, ArrowUpRight, CheckCircle2, GitBranch, History, Settings2, Signpost } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { sessionHref } from "@/components/study/sessionHref";
import { EvidenceBadges } from "@/components/ui/EvidenceBadges";
import { LoadView, useAction } from "@/components/ui/LoadView";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { api, type InsightsResponseDto } from "@/lib/api-client";
import { formatLocalDateTime } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Preferences } from "./Preferences";

type Objective = InsightsResponseDto["objectives"][number];
type EvidenceEvent = InsightsResponseDto["timeline"][number];

function ObjectiveMap({ objectives }: { objectives: Objective[] }) {
  const byId = new Map(objectives.map((objective) => [objective.id, objective]));
  return (
    <section className="space-y-4" aria-labelledby="map-heading">
      <h2 id="map-heading" className="flex items-center gap-3">
        <GitBranch aria-hidden size={22} className="text-brand" />{t("insights.mapHeading")}
      </h2>
      {!objectives.length && <p className="panel p-5 text-muted">{t("library.noObjectives")}</p>}
      {objectives.map((objective) => (
        <article key={objective.id} id={`objective-${objective.id}`} tabIndex={-1}
          className="panel space-y-5 p-5 target:border-brand sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-[1_1_24rem]">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-[1.625rem]">{objective.title}</h3>
                {objective.readyToMoveOn && <span className="badge bg-independent-bg text-independent">
                  <CheckCircle2 aria-hidden size={16} />{t("insights.ready")}
                </span>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                <span className="font-semibold">{t("insights.prerequisites")}</span>
                {!objective.prerequisiteIds.length && t("insights.none")}
                {objective.prerequisiteIds.map((id) => {
                  const prerequisite = byId.get(id);
                  return prerequisite ? (
                    <a className="text-action text-sm" key={id} href={`#objective-${id}`}>
                      {prerequisite.title}<ArrowUpRight size={15} aria-hidden />
                    </a>
                  ) : <span key={id}>{t("insights.missing")}</span>;
                })}
              </div>
            </div>
            <Link href={`/study/${encodeURIComponent(objective.slug || objective.id)}`} className="outline-action"
              aria-label={`${t("nav.study")} · ${objective.title}`}>
              {t("nav.study")}<ArrowRight size={17} aria-hidden />
            </Link>
          </div>
          <EvidenceBadges evidence={objective.evidence} />
          {(objective.originalExplanation || objective.revisedExplanation) &&
            <dl className="grid gap-4 border-t border-hairline pt-4 sm:grid-cols-2">
              {([["original", objective.originalExplanation], ["revised", objective.revisedExplanation]] as const).map(([label, value]) =>
                value && <div key={label}>
                  <dt className="mb-1 font-semibold">{t(`insights.${label}`)}</dt>
                  <dd className="whitespace-pre-wrap text-muted" dir="auto">{value}</dd>
                </div>)}
            </dl>}
          <div className="flex gap-3 rounded-xl bg-wash p-4 text-brand-deep">
            <Signpost aria-hidden size={19} className="mt-0.5" />
            <div>
              <h4 className="mb-1 font-sans text-base font-semibold tracking-normal">{t("study.teach.summaryNext")}</h4>
              <p>{objective.suggestedNextStep.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (date) => formatLocalDateTime(date))}</p>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

function Dispute({ entry, dismiss }: { entry: EvidenceEvent; dismiss: () => void }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const { pending, error, run } = useAction();
  return (
    <Modal title={t("insights.disputeCta")} onDismiss={dismiss}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (note.trim().length < 3) return;
        void run(async () => {
          const { retrySession } = await api.disputeEvidence(entry.id, note.trim());
          router.push(sessionHref(retrySession.session));
        });
      }}>
        <p className="font-semibold">{entry.objectiveTitle} · {t(`evidence.dimensions.${entry.dimension}`)}</p>
        <p className="text-muted">{t("insights.disputeEffect")}</p>
        <label className="field-label">{t("insights.disputePrompt")}
          <textarea className="field" data-initial-focus required minLength={3} maxLength={1000} rows={4}
            readOnly={pending} value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        {error != null && <ErrorBanner error={error} />}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="outline-action" onClick={dismiss}>{t("app.cancel")}</button>
          <button className="action" disabled={pending || note.trim().length < 3}>
            {t(pending ? "app.saving" : "insights.disputeSubmit")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Timeline({ timeline, objectives }: Pick<InsightsResponseDto, "timeline" | "objectives">) {
  const [selected, setSelected] = useState("");
  const [dispute, setDispute] = useState<EvidenceEvent | null>(null);
  const events = timeline.filter((entry) => !selected || entry.objectiveId === selected)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  return (
    <section className="space-y-4" aria-labelledby="timeline-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="flex items-center gap-3" id="timeline-heading">
          <History size={22} aria-hidden className="text-brand" />{t("insights.timelineHeading")}
        </h2>
        <select className="field sm:max-w-xs" value={selected} aria-label={t("insights.filter")}
          onChange={(event) => setSelected(event.target.value)}>
          <option value="">{t("insights.all")}</option>
          {objectives.map((objective) => <option key={objective.id} value={objective.id}>{objective.title}</option>)}
        </select>
      </div>
      {!events.length ? <p className="panel p-5 text-muted">{t("insights.emptyTimeline")}</p> :
        <ol className="ml-2 space-y-5 border-l border-control pl-5 sm:pl-7">
          {events.map((entry) => (
            <li key={entry.id} className="relative">
              <span aria-hidden className="absolute top-6 -left-7 size-3.5 rounded-full border-2 border-paper bg-brand sm:-left-9" />
              <article className="panel space-y-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3>{entry.objectiveTitle}</h3>
                  <time className="text-sm text-muted tabular-nums" dateTime={entry.createdAt}>{formatLocalDateTime(entry.createdAt)}</time>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{t(`evidence.dimensions.${entry.dimension}`)}</strong>
                  <span className="badge" data-state={entry.previousState}>{t(`evidence.states.${entry.previousState}`)}</span>
                  <ArrowRight size={17} aria-hidden /><span className="sr-only">{t("insights.to")}</span>
                  <span className="badge" data-state={entry.newState}>{t(`evidence.states.${entry.newState}`)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {entry.assisted && <span className="badge bg-help-bg text-help">{t("insights.assistedTag")}</span>}
                  {!entry.assisted && !entry.deferred && <span className="badge bg-new-bg text-new">{t("insights.independentTag")}</span>}
                  {entry.deferred && <span className="badge bg-blue-wash text-blue-ink">{t("insights.deferredTag")}</span>}
                  {entry.disputed && <span className="badge bg-recheck-bg text-recheck">{t("insights.disputedTag")}</span>}
                </div>
                {entry.learnerResponse && <blockquote className="border-l-2 border-sage pl-3 whitespace-pre-wrap text-muted" dir="auto">
                  {entry.learnerResponse.length > 400 ? entry.learnerResponse.slice(0, 400) + "…" : entry.learnerResponse}
                </blockquote>}
                {entry.reason && <p><strong>{t(entry.modelId ? "study.reason" : "insights.reason")}</strong> · {entry.reason}</p>}
                {entry.disputed ? <p className="text-muted">{entry.disputeNote}</p> :
                  <button className="text-action" aria-haspopup="dialog" onClick={() => setDispute(entry)}>{t("insights.disputeCta")}</button>}
              </article>
            </li>
          ))}
        </ol>}
      {dispute && <Dispute entry={dispute} dismiss={() => setDispute(null)} />}
    </section>
  );
}

export function InsightsView() {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>{t("insights.heading")}</h1>
        <a className="text-action" href="#preferences"><Settings2 size={18} aria-hidden />{t("insights.settingsHeading")}</a>
      </div>
      <LoadView load={api.getInsights}>{(data) => <>
        <ObjectiveMap objectives={data.objectives} />
        <Timeline timeline={data.timeline} objectives={data.objectives} />
        <Preferences user={data.user} />
      </>}</LoadView>
    </div>
  );
}
