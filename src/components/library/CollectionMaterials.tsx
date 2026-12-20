"use client";

import { FileText, RefreshCw, Trash2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type CollectionWithItemsDto, type SourceDto } from "@/lib/api-client";
import { formatLocalDate, formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { PassageInspector } from "./PassageInspector";

function SourceRow({ source, refresh }: { source: SourceDto; refresh: () => Promise<void> }) {
  const [modal, setModal] = useState<"inspect" | "delete" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function changeSource(action: "delete" | "retry") {
    setPending(true);
    setError(null);
    try {
      if (action === "delete") {
        await api.deleteSource(source.id);
        setModal(null);
      } else {
        await api.retrySource(source.id);
      }
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_15rem] items-center gap-3">
          <FileText size={20} className="text-muted" aria-hidden />
          <div>
            <p className="font-semibold">{source.fileName}</p>
            <time className="text-sm text-muted" dateTime={source.createdAt}>{formatLocalDate(source.createdAt)}</time>
          </div>
        </div>
        <div role="status" aria-atomic="true">
          <span className="sr-only">{source.fileName} </span>
          <span className="badge" data-state={source.status}>{t(`library.status.${source.status}`)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(source.status === "ready" || source.status === "needs_review") && (
            <button className="text-action" onClick={() => setModal("inspect")} aria-haspopup="dialog">
              {t("library.inspectPassages")}
            </button>
          )}
          {source.status === "failed" && (
            <button className="text-action" onClick={() => changeSource("retry")} disabled={pending}>
              <RefreshCw size={16} aria-hidden />{t("library.retryProcessing")}
            </button>
          )}
          <button className="icon-action text-danger hover:bg-danger-bg" disabled={pending}
            aria-haspopup="dialog" aria-label={`${t("library.deleteSource")} · ${source.fileName}`}
            title={t("library.deleteSource")} onClick={() => { setError(null); setModal("delete"); }}>
            <Trash2 size={18} aria-hidden />
          </button>
        </div>
      </div>
      {source.status === "failed" && source.errorMessage && (
        <p className="mt-1 text-sm text-danger">{source.errorMessage}</p>
      )}
      {error != null && !modal && <ErrorBanner error={error} />}
      {modal === "inspect" && (
        <PassageInspector source={source} onDismiss={() => setModal(null)} refresh={refresh} />
      )}
      {modal === "delete" && (
        <Modal title={t("library.deleteSource")} onDismiss={() => setModal(null)}>
          <div className="space-y-4">
            <p className="font-semibold">{source.fileName}</p>
            <p>{t("library.deleteSourceConfirm")}</p>
            {error != null && <ErrorBanner error={error} />}
            <div className="flex flex-wrap justify-end gap-3">
              <button className="outline-action" data-initial-focus onClick={() => setModal(null)}>{t("app.cancel")}</button>
              <button className="danger-action" disabled={pending} onClick={() => changeSource("delete")}>
                {t(pending ? "app.loading" : "library.deleteSource")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </li>
  );
}

const fileLimit = 5;

export function CollectionMaterials({ collection, refresh }: {
  collection: Pick<CollectionWithItemsDto, "id" | "sources">;
  refresh: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const limits = useId();
  const [pending, setPending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [issue, setIssue] = useState("");
  const [error, setError] = useState<unknown>(null);
  const full = collection.sources.length >= fileLimit;

  async function upload(files: FileList) {
    if (pending || full || !files.length) return;
    setError(null);
    const file = files[0];
    if (files.length !== 1) return setIssue(t("library.oneFile"));
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) return setIssue(t("library.fileType"));
    if (!file.size || file.size > 15 * 1024 * 1024) return setIssue(t("library.fileSize"));
    setIssue("");
    setPending(true);
    try {
      const body = new FormData();
      body.set("collectionId", collection.id);
      body.set("file", file);
      await api.uploadSource(body);
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-sans text-base tracking-normal">{t("library.uploadHeading")}</h4>
        <p className="text-sm text-muted">
          {t("library.fileCount", "en", { count: formatLocalNumber(collection.sources.length), limit: formatLocalNumber(fileLimit) })}
        </p>
      </div>
      <div className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-control p-4 ${dragging ? "bg-sage" : "bg-paper"}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(!full && !pending); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void upload(event.dataTransfer.files); }}>
        <p id={limits} className="max-w-[60ch] flex-[1_1_22rem] text-[0.9375rem] text-muted">{t("library.uploadLimitsNotice")}</p>
        <input ref={input} type="file" hidden accept=".pdf,.docx,.txt" disabled={pending || full}
          aria-label={t("library.uploadCta")} onChange={(event) => {
            if (event.target.files) void upload(event.target.files);
            event.target.value = "";
          }} />
        <div className="flex flex-wrap items-center gap-3">
          <button className="outline-action" disabled={pending || full} aria-describedby={limits}
            onClick={() => input.current?.click()}>
            <Upload aria-hidden size={17} />{t(pending ? "library.uploading" : "library.uploadCta")}
          </button>
          {!full && !pending && <span className="hidden text-sm text-muted sm:inline">{t("library.dropHint")}</span>}
        </div>
      </div>
      {full && <StatusBanner>{t("library.fileLimit")}</StatusBanner>}
      {issue && <StatusBanner variant="error">{issue}</StatusBanner>}
      {error != null && <ErrorBanner error={error} />}
      {collection.sources.length > 0 && (
        <ul className="divide-y divide-hairline">
          {collection.sources.map((source) => <SourceRow key={source.id} source={source} refresh={refresh} />)}
        </ul>
      )}
    </div>
  );
}
