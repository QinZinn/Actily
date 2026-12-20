import { useEffect, useRef, type ReactNode } from "react";
import type { SessionTurnDto, StudySessionDetailsDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import { FractionBarVisual } from "./FractionBarVisual";

export function Conversation({ turns, decisions, renderTutor }: {
  turns: SessionTurnDto[];
  decisions?: StudySessionDetailsDto["decisions"];
  renderTutor?: (turn: SessionTurnDto) => ReactNode;
}) {
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = thread.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [turns.length]);

  return (
    <div ref={thread} role="log" aria-live="polite" aria-label={t("study.conversation")} tabIndex={turns.length ? 0 : undefined}
      className="max-h-[45dvh] space-y-4 overflow-y-auto rounded-lg p-1 empty:sr-only">
      {turns.map((turn, index) => {
        const learner = turn.role === "learner";
        const reason = turn.role === "may" && decisions?.find((d) => d.learnerTurnId === turns[index - 1]?.id)?.reason;
        return (
          <div key={turn.id} className={learner ? "ml-auto max-w-[90%]" : "max-w-[66ch]"}>
            <div className={`rounded-xl px-4 py-3 ${learner ? "bg-new-bg" : "bg-wash"}`}>
              <p className={`mb-1 font-bold ${learner ? "text-muted" : "text-brand-deep"}`}>{t(`study.roles.${turn.role}`)}</p>
              {turn.isGeneratedExample && <span className="badge mb-2 bg-blue-wash text-blue-ink">{t("study.explore.generatedExampleBadge")}</span>}
              {turn.role === "tutor" && renderTutor ? renderTutor(turn) :
                <p className="leading-relaxed whitespace-pre-wrap" dir="auto">{turn.content}</p>}
              {turn.visualAidJson?.type === "fraction_bars" && <FractionBarVisual visual={turn.visualAidJson} />}
            </div>
            {reason && <p className="mt-2 px-2 text-sm text-muted"><strong>{t("study.reason")}</strong> · {reason}</p>}
          </div>
        );
      })}
    </div>
  );
}
