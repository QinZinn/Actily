"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type PassageDto, type SourceDto } from "@/lib/api-client";
import { formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";

function Passage({ passage, onConfirmed }: {
  passage: PassageDto;
  onConfirmed: (updated: PassageDto) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [empty, setEmpty] = useState(false);
  const page = passage.pageNumber == null ? "" : t("library.page", "en", {
    number: formatLocalNumber(passage.pageNumber),
  });
  const heading = [page, passage.sectionTitle === page ? null : passage.sectionTitle]
    .filter(Boolean).join(" · ") || t("library.section", "en", {
      number: formatLocalNumber(passage.sequenceIndex + 1),
    });

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const correctedContent = String(new FormData(event.currentTarget).get("content")).trim();
    if (!correctedContent) {
      setEmpty(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      const result = await api.confirmPassage(passage.sourceId, {
        passageId: passage.id,
        correctedContent: correctedContent === passage.content ? undefined : correctedContent,
      });
      onConfirmed(result.passage);
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  const flagged = passage.needsReview;
  return (
    <article className={`space-y-3 rounded-xl border p-4 ${flagged ? "border-help bg-help-bg/40" : "border-hairline"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xl">{heading}</h3>
        <span className="badge" role="status" data-state={flagged ? "needs_review" : "ready"}>
          {t(flagged ? "library.status.needs_review" : "library.status.ready")}
        </span>
      </div>
      {flagged ? (
        <form onSubmit={confirm} className="grid gap-3">
          {passage.reviewReason && <p className="text-sm text-help">{passage.reviewReason}</p>}
          <label className="field-label">
            {t("library.passageText")}
            <textarea name="content" lang={passage.originalLanguage} dir="auto" className="field" rows={6}
              required maxLength={10000} defaultValue={passage.content} readOnly={pending}
              aria-invalid={empty} onChange={() => setEmpty(false)} />
          </label>
          {empty && <p role="alert" className="text-danger">{t("library.passageLength")}</p>}
          {error != null && <ErrorBanner error={error} />}
          <button className="action justify-self-start" type="submit" disabled={pending}>
            {t(pending ? "app.saving" : "library.confirmPassage")}
          </button>
        </form>
      ) : (
        <p className="leading-relaxed whitespace-pre-wrap" dir="auto" lang={passage.originalLanguage}>{passage.content}</p>
      )}
    </article>
  );
}

export function PassageInspector({ source, onDismiss, refresh }: {
  source: SourceDto;
  onDismiss: () => void;
  refresh: () => void;
}) {
  const [passages, setPassages] = useState<PassageDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    api.getSourceDetail(source.id).then((detail) => {
      if (active) setPassages(detail.passages);
    }).catch((err) => { if (active) setError(err); });
    return () => { active = false; };
  }, [source.id, attempt]);

  function confirmed(updated: PassageDto) {
    setPassages((items) => items?.map((item) => item.id === updated.id ? updated : item) ?? null);
    refresh();
  }

  return (
    <Modal wide title={t("library.inspectPassages")} onDismiss={onDismiss}>
      <div className="space-y-4">
        <p className="font-semibold">{source.fileName}</p>
        {error != null && <ErrorBanner error={error} onRetry={() => setAttempt((n) => n + 1)} />}
        {!passages && !error && <p role="status">{t("app.loading")}</p>}
        {passages?.length === 0 && <p>{t("library.noPassages")}</p>}
        {passages?.some((passage) => passage.needsReview) && (
          <StatusBanner variant="warning">{t("library.needsReviewBanner")}</StatusBanner>
        )}
        {passages?.map((passage) => (
          <Passage key={passage.id} passage={passage} onConfirmed={confirmed} />
        ))}
      </div>
    </Modal>
  );
}
