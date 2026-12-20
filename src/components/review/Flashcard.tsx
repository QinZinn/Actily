import { Eye, LockKeyhole, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { api, createIdempotencyKey, type FlashcardDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import type { FsrsRating } from "@/lib/types/domain";

export type CardDialog = { type: "edit" | "delete" | "merge"; card: FlashcardDto; showBack?: boolean };
export type Mutate = (action: () => Promise<unknown>) => void;

export function Flashcard({ card, gated, pending, mutate, open }: {
  card: FlashcardDto;
  gated: boolean;
  pending: boolean;
  mutate: Mutate;
  open: (dialog: CardDialog) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const answer = useRef<HTMLParagraphElement>(null);
  const attempt = useRef<{ rating: FsrsRating; key: string } | null>(null);
  const suggested = card.status === "suggested";
  useEffect(() => {
    if (revealed) answer.current?.focus();
  }, [revealed]);

  function rate(rating: FsrsRating) {
    if (!revealed || gated || pending) return;
    if (attempt.current?.rating !== rating) attempt.current = { rating, key: createIdempotencyKey("rate") };
    const { key } = attempt.current;
    mutate(() => api.rateFlashcard(card.id, rating, key));
  }

  if (gated) return (
    <article className="panel flex items-start gap-3 bg-rail p-5">
      <LockKeyhole className="mt-1 text-muted" size={20} aria-hidden />
      <div>
        <h3>{card.objectiveTitle || t("review.locked")}</h3>
        <p className="mt-1 text-muted">{t("review.cardsGatedNotice")}</p>
      </div>
    </article>
  );

  return (
    <article className="panel flex min-w-0 flex-col items-start gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-muted">
        {card.objectiveTitle}
        {suggested && <span className="badge bg-blue-wash text-blue-ink">{t(`review.origin.${card.origin}`)}</span>}
      </div>
      <h3 className="whitespace-pre-wrap" dir="auto">{card.front}</h3>
      {!suggested && !revealed && <p className="text-muted">{t("review.recallPrompt")}</p>}
      {(suggested || revealed) && (
        <p ref={answer} tabIndex={-1} className="w-full rounded-lg bg-wash p-3 whitespace-pre-wrap" dir="auto" aria-live="polite">{card.back}</p>
      )}
      <div className="mt-auto w-full space-y-3">
        {suggested ? (
          <div className="flex flex-wrap gap-3">
            <button className="outline-action" disabled={pending}
              onClick={() => mutate(() => api.updateFlashcard(card.id, { status: "accepted" }))}>
              {t("review.acceptCard")}
            </button>
            <button className="text-action" disabled={pending} aria-haspopup="dialog"
              onClick={() => open({ type: "merge", card })}>{t("review.mergeCard")}</button>
            <button className="text-action" disabled={pending}
              onClick={() => mutate(() => api.updateFlashcard(card.id, { status: "dismissed" }))}>
              {t("review.dismissCard")}
            </button>
          </div>
        ) : revealed ? (
          <div role="group" aria-label={t("review.rate")} className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-2 xl:grid-cols-4">
            {(["again", "hard", "good", "easy"] as const).map((rating) =>
              <button className="outline-action px-2" key={rating} disabled={pending} onClick={() => rate(rating)}>
                {t(`review.ratings.${rating}`)}
              </button>)}
          </div>
        ) : (
          <button className="outline-action" disabled={pending} onClick={() => setRevealed(true)}>
            <Eye size={18} aria-hidden />{t("review.revealAnswer")}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-hairline pt-2">
          {!suggested && <button className="text-action" disabled={pending}
            onClick={() => mutate(() => api.updateFlashcard(card.id, { snoozeDays: 1 }))}>{t("review.snooze1Day")}</button>}
          <button className="text-action" aria-haspopup="dialog" disabled={pending}
            onClick={() => open({ type: "edit", card, showBack: suggested || revealed })}>
            <Pencil aria-hidden size={16} />{t("review.editCard")}
          </button>
          <button className="text-action text-danger" disabled={pending} aria-haspopup="dialog"
            onClick={() => open({ type: "delete", card })}><Trash2 aria-hidden size={16} />{t("app.delete")}</button>
        </div>
      </div>
    </article>
  );
}

export function FlashcardDialog({ dialog: { card, type, showBack }, targets, pending, error, dismiss, mutate }: {
  dialog: CardDialog;
  targets: FlashcardDto[];
  pending: boolean;
  error: unknown;
  dismiss: () => void;
  mutate: Mutate;
}) {
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [editingBack, setEditingBack] = useState(showBack);
  const [target, setTarget] = useState("");
  const disabled = type === "merge" ? !target : type === "edit" && (!front.trim() || !back.trim());

  return (
    <Modal title={t(`review.dialog.${type}`)} onDismiss={dismiss}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (type === "delete") mutate(() => api.deleteFlashcard(card.id));
        if (type === "edit") mutate(() => api.updateFlashcard(card.id, {
          front: front.trim(), back: editingBack ? back.trim() : undefined,
        }));
        if (type === "merge") mutate(() => api.mergeFlashcards(card.id, target));
      }}>
        {type === "delete" && <>
          <p className="font-semibold">{card.front}</p>
          <p>{t("review.confirmDelete")}</p>
        </>}
        {type === "edit" && <>
          <label className="field-label">{t("review.front")}
            <textarea className="field" data-initial-focus required maxLength={1000} value={front}
              onChange={(event) => setFront(event.target.value)} readOnly={pending} />
          </label>
          {editingBack ? <label className="field-label">{t("review.back")}
            <textarea className="field" required maxLength={2000} rows={6} value={back}
              onChange={(event) => setBack(event.target.value)} readOnly={pending} />
          </label> : <button type="button" className="outline-action" disabled={pending}
            onClick={() => setEditingBack(true)}>{t("review.revealAnswer")}</button>}
        </>}
        {type === "merge" && (targets.length ? <>
          <p>{t("review.mergeNote")}</p>
          <label className="field-label">{t("review.mergeInto")}
            <select className="field" data-initial-focus required disabled={pending} value={target}
              onChange={(event) => setTarget(event.target.value)}>
              <option value="">{t("review.chooseCard")}</option>
              {targets.map((other) => <option key={other.id} value={other.id}>{other.front}</option>)}
            </select>
          </label>
        </> : <p>{t("review.noTargets")}</p>)}
        {error != null && <ErrorBanner error={error} />}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="outline-action" data-initial-focus={type === "delete" || undefined} onClick={dismiss}>
            {t("app.cancel")}
          </button>
          <button type="submit" disabled={pending || disabled} className={type === "delete" ? "danger-action" : "action"}>
            {t(pending ? "app.saving" : type === "merge" ? "review.mergeCard" : type === "edit" ? "app.save" : "app.delete")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
