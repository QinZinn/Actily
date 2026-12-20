import { BookOpen, BookmarkPlus, MessageCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useAction } from "@/components/ui/LoadView";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { api, type PassageDto, type SessionTurnDto, type StudySessionDetailsDto } from "@/lib/api-client";
import { formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { CitationRef } from "@/lib/types/domain";
import { Composer, focusComposer, type ComposerProps } from "./Composer";
import { Conversation } from "./Conversation";

function passageTitle(passage: PassageDto) {
  const page = passage.pageNumber == null ? "" :
    t("library.page", "en", { number: formatLocalNumber(passage.pageNumber) });
  return [page, passage.sectionTitle].filter(Boolean).join(" · ") ||
    t("library.section", "en", { number: formatLocalNumber(passage.sequenceIndex + 1) });
}

function Passage({ passage, selected, select, ask, objectiveId, pending }: {
  passage: PassageDto;
  selected: boolean;
  select: () => void;
  ask: () => void;
  objectiveId: string;
  pending: boolean;
}) {
  const save = useAction();
  const [saved, setSaved] = useState(false);
  const title = passageTitle(passage);
  const long = passage.content.length > 2000;

  function suggest() {
    void save.run(async () => {
      await api.createFlashcard({
        objectiveId, sourcePassageId: passage.id, origin: "passage", status: "suggested",
        front: t("study.explore.cardFront", "en", { title }).slice(0, 1000),
        back: long ? passage.content.slice(0, 1999) + "…" : passage.content,
      });
      setSaved(true);
    });
  }

  return (
    <article id={`passage-${passage.id}`} className={`rounded-xl border p-4 ${selected
      ? "border-brand bg-wash" : "border-hairline bg-surface"}`}>
      <h3 className="mb-2 text-xl">{title}</h3>
      {passage.needsReview && <span className="badge mb-2" data-state="needs_review">{t("library.status.needs_review")}</span>}
      <button className="block min-h-11 w-full text-start leading-relaxed whitespace-pre-wrap select-text"
        type="button" lang={passage.originalLanguage} dir="auto" aria-pressed={selected}
        data-passage={passage.id} onClick={select}>
        {passage.content}
      </button>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
        <button className="text-action text-left" disabled={pending} onClick={ask}>
          <MessageCircle size={17} aria-hidden />{t("study.explore.askSelectionCta")}
        </button>
        {saved ? <p role="status" className="text-sm font-semibold text-independent">{t("study.explore.saved")}</p> :
          <button className="text-action text-left" disabled={save.pending} onClick={suggest}>
            <BookmarkPlus size={17} aria-hidden />{t(save.pending ? "app.saving" : "study.explore.saveToFlashcards")}
          </button>}
      </div>
      {long && <p className="mt-1 text-sm text-muted">{t("study.explore.excerpt")}</p>}
      {save.error != null && <ErrorBanner error={save.error} onRetry={suggest} />}
    </article>
  );
}

function TutorReply({ turn, open, passages }: {
  turn: SessionTurnDto;
  open: (citation: CitationRef) => void;
  passages: PassageDto[];
}) {
  const citations = turn.citationsJson;
  const unsupported = !citations.length ||
    /(?:source|material|passages?)\b.{0,48}\b(?:cannot|can't|does not|do not|doesn’t|don’t|insufficient)/i.test(turn.content);
  return (
    <>
      <p dir="auto" className="leading-relaxed whitespace-pre-wrap">{turn.content.replace(/\[passage:[\w-]+\]/gi, "")}</p>
      {unsupported && <span className="badge mt-2 bg-help-bg text-help">{t("study.explore.notInSourceBadge")}</span>}
      <div className="mt-2 flex flex-wrap gap-2">
        {citations.map((citation, index) => {
          const passage = passages.find((p) => p.id === citation.passageId);
          const section = formatLocalNumber(passage ? passage.sequenceIndex + 1 : index + 1);
          const label = citation.pageNumber == null ? t("library.section", "en", { number: section }) :
            t("study.explore.citation", "en", { page: formatLocalNumber(citation.pageNumber), section });
          return (
            <button key={citation.passageId} onClick={() => open(citation)}
              aria-label={[label, citation.sourceTitle, citation.sectionTitle].filter(Boolean).join(" · ")}
              className="outline-action min-h-11 px-3 text-sm">
              <BookOpen size={16} aria-hidden />{label}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function ExplorePanel({ details, ...composer }: ComposerProps & { details: StudySessionDetailsDto }) {
  const turns = details.turns.filter((turn) => turn.mode === "explore");
  const { draft } = composer;
  const [sheet, setSheet] = useState<"all" | "citation" | null>(null);
  const [highlight, setHighlight] = useState(draft.selectedPassageId);
  const passages = [...details.passages];
  // Citations can refer to a retrieved passage outside the objective's source.
  for (const citation of turns.flatMap((turn) => turn.citationsJson)) {
    if (!passages.some((passage) => passage.id === citation.passageId)) {
      passages.push({
        ...citation, id: citation.passageId, content: citation.quote, sequenceIndex: passages.length,
        needsReview: false, reviewReason: null,
      });
    }
  }
  const selected = passages.find((passage) => passage.id === draft.selectedPassageId);

  useEffect(() => {
    function markSelection() {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) return;
      const element = selection.anchorNode?.parentElement?.closest<HTMLElement>("[data-passage]");
      if (element?.dataset.passage && element.contains(selection.focusNode)) setHighlight(element.dataset.passage);
    }
    document.addEventListener("selectionchange", markSelection);
    return () => document.removeEventListener("selectionchange", markSelection);
  }, []);

  function open(citation: CitationRef) {
    setHighlight(citation.passageId);
    if (window.matchMedia("(min-width: 48rem)").matches) {
      const target = document.getElementById(`passage-${citation.passageId}`);
      target?.querySelector("button")?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    } else {
      setSheet("citation");
    }
  }

  function showPassage(passage: PassageDto) {
    return (
      <Passage key={passage.id} passage={passage} selected={highlight === passage.id} objectiveId={details.objective.id}
        pending={composer.pending} select={() => setHighlight(passage.id)}
        ask={() => {
          setHighlight(passage.id);
          draft.change({ selectedPassageId: passage.id });
          if (sheet) {
            setSheet(null);
            requestAnimationFrame(focusComposer);
          } else {
            focusComposer();
          }
        }} />
    );
  }

  return (
    <div className="grid items-start gap-5 md:grid-cols-2">
      <section className="panel min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="explore-title">
        <h2 id="explore-title">{t("study.explore.heading")}</h2>
        <button className="outline-action w-full md:hidden" aria-haspopup="dialog" onClick={() => setSheet("all")}>
          <BookOpen size={18} aria-hidden />{t("study.explore.sourcePanelTitle")}
        </button>
        <Conversation turns={turns} renderTutor={(turn) =>
          <TutorReply turn={turn} open={open} passages={passages} />} />
        {!turns.length && <p className="text-muted">{t("study.explore.intro")}</p>}
        <Composer {...composer}>
          {selected && <div className="flex items-center justify-between gap-2 rounded-lg bg-wash pl-3 text-sm text-brand-deep">
            <p>{passageTitle(selected)}</p>
            <button type="button" className="icon-action" disabled={composer.pending} aria-label={t("study.explore.clear")}
              onClick={() => { draft.change({ selectedPassageId: undefined }); setHighlight(undefined); }}>
              <X aria-hidden size={17} />
            </button>
          </div>}
        </Composer>
      </section>
      <aside className="hidden min-w-0 md:block" aria-labelledby="passages-title">
        <h2 id="passages-title" className="mb-3">{t("study.explore.sourcePanelTitle")}</h2>
        {!sheet && <div className="max-h-[60dvh] space-y-4 overflow-y-auto p-1">
          {passages.length ? passages.map(showPassage) : <p>{t("library.noPassages")}</p>}
        </div>}
      </aside>
      {sheet && <Modal sheet title={t("study.explore.sourcePanelTitle")} onDismiss={() => setSheet(null)}>
        <div className="space-y-4">
          {passages.length ? passages.filter((p) => sheet === "all" || highlight === p.id).map(showPassage) :
            <p>{t("library.noPassages")}</p>}
        </div>
      </Modal>}
    </div>
  );
}
