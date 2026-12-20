"use client";

import { X } from "lucide-react";
import { useLayoutEffect, useId, useRef } from "react";
import { t } from "@/lib/i18n";

type ModalProps = {
  title: string;
  onDismiss: () => void;
  children: React.ReactNode;
  wide?: boolean;
  sheet?: boolean;
};

export function Modal({ title, onDismiss, children, wide, sheet }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog ref={ref} aria-labelledby={heading}
      className={sheet ? "mt-auto mb-0 max-h-[85dvh] w-full max-w-2xl rounded-b-none pb-[env(safe-area-inset-bottom)]"
        : wide ? "w-[min(48rem,100%-2rem)]" : ""}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-hairline bg-surface py-3 pr-3 pl-5 sm:pl-6">
        <h2 id={heading}>{title}</h2>
        <button type="button" onClick={onDismiss} aria-label={t("app.close")} className="icon-action">
          <X aria-hidden size={20} />
        </button>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </dialog>
  );
}
