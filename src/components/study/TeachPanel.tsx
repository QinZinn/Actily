import { Lightbulb, PencilLine } from "lucide-react";
import { useState } from "react";
import { StatusBanner } from "@/components/ui/StatusBanner";
import type { StudySessionDetailsDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import { Composer, focusComposer, type ComposerProps } from "./Composer";
import { Conversation } from "./Conversation";

export function TeachPanel({ details, hint, assisted, help, ...composer }: ComposerProps & {
  details: StudySessionDetailsDto;
  hint?: string;
  assisted: boolean;
  help: () => void;
}) {
  const summary = details.session.summaryJson;
  const [dismissed, setDismissed] = useState<typeof summary>(null);
  const turns = details.turns.filter((turn) => turn.mode === "teach");
  function correctMay() {
    const prefix = t("study.teach.correction");
    const { draftText } = composer.draft;
    if (!draftText.startsWith(prefix)) composer.draft.change({ draftText: `${prefix} ${draftText}` });
    focusComposer();
  }
  return (
    <section className="panel space-y-2 p-4 sm:space-y-4 sm:p-6" aria-labelledby="teach-title">
      <div>
        <h2 id="teach-title">{t("study.teach.heading")}</h2>
        <p className="mt-1 hidden text-muted sm:block">{t("study.teach.subtitle")}</p>
      </div>
      {turns.length > 0 ? <Conversation turns={turns} decisions={details.decisions} /> :
        <p className="rounded-xl bg-wash p-4">{details.objective.description}</p>}
      {assisted && <StatusBanner variant="warning" title={t("study.teach.assisted")}>{hint}</StatusBanner>}
      {summary && summary !== dismissed && (
        <section aria-live="polite" className="space-y-4 rounded-xl bg-wash p-4 sm:p-5">
          <h3>{t("study.teach.summaryHeading")}</h3>
          <dl className="grid gap-4 sm:grid-cols-2">
            {([
              ["summaryOriginal", summary.originalClaim], ["summaryRevision", summary.revision],
              ["summarySuccess", summary.successfulAction], ["summaryNext", summary.nextStep],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="font-semibold text-brand-deep">{t(`study.teach.${label}`)}</dt>
                <dd className="whitespace-pre-wrap">{value || t("study.teach.noRecord")}</dd>
              </div>
            ))}
          </dl>
          <button className="outline-action" onClick={() => { setDismissed(summary); focusComposer(); }}>
            {t("study.teach.continueStudying")}
          </button>
        </section>
      )}
      <Composer {...composer} />
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <button className="text-action" type="button" disabled={composer.pending} onClick={correctMay}>
          <PencilLine size={17} aria-hidden />{t("study.teach.correctMayCta")}
        </button>
        <button className="text-action" type="button" disabled={composer.pending} onClick={help}>
          <Lightbulb size={17} aria-hidden />{t("study.teach.askTutorCta")}
        </button>
      </div>
    </section>
  );
}
