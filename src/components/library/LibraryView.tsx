"use client";

import { ArrowRight, BookOpen, FolderClosed, FolderPlus, PencilLine, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { StarterUnits } from "@/components/ui/StarterUnits";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type CollectionWithItemsDto, type ObjectiveDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import { CollectionMaterials } from "./CollectionMaterials";

function NewCollection({ onDismiss, onCreated }: { onDismiss: () => void; onCreated: () => void }) {
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title")).trim();
    if (!title) {
      setInvalid(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.createCollection({ title, description: String(fields.get("description")).trim() });
      onCreated();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title={t("library.newCollectionCta")} onDismiss={onDismiss}>
      <form onSubmit={create} className="grid gap-4">
        <label className="field-label">
          {t("library.collectionTitleLabel")}
          <input className="field" data-initial-focus required name="title" maxLength={140}
            aria-invalid={invalid} onChange={() => setInvalid(false)} />
        </label>
        {invalid && <p role="alert" className="text-danger">{t("library.titleRequired")}</p>}
        <label className="field-label">
          {t("library.collectionDescLabel")}
          <textarea className="field" name="description" rows={3} maxLength={600} />
        </label>
        {error != null && <ErrorBanner error={error} />}
        <div className="flex flex-wrap justify-end gap-3">
          <button className="text-action px-3" type="button" onClick={onDismiss}>{t("app.cancel")}</button>
          <button className="action" type="submit" disabled={pending}>
            {t(pending ? "app.saving" : "library.createCollectionCta")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Objective({ objective, refresh }: { objective: ObjectiveDto; refresh: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const editButton = useRef<HTMLButtonElement>(null);

  function close() {
    setEditing(false);
    setInvalid(false);
    setError(null);
    requestAnimationFrame(() => editButton.current?.focus());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get("title")).trim();
    const description = String(fields.get("description")).trim();
    if (title.length < 2 || description.length < 5) {
      setInvalid(true);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.updateObjective(objective.id, { title, description });
      await refresh();
      close();
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  if (editing) {
    return (
      <form className="grid gap-4 py-4" onSubmit={save} onChange={() => setInvalid(false)}
        onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
        <label className="field-label">
          {t("library.objectiveTitle")}
          <input className="field" autoFocus required name="title" minLength={2} maxLength={160} defaultValue={objective.title} />
        </label>
        <label className="field-label">
          {t("library.objectiveDescription")}
          <textarea className="field" required name="description" rows={3} minLength={5} maxLength={1000}
            defaultValue={objective.description} />
        </label>
        {invalid && <p className="text-danger" role="alert">{t("library.objectiveLength")}</p>}
        {error != null && <ErrorBanner error={error} />}
        <div className="flex gap-4">
          <button className="action" type="submit" disabled={pending}>{t(pending ? "app.saving" : "app.save")}</button>
          <button className="text-action" type="button" onClick={close}>{t("app.cancel")}</button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 flex-[1_1_22rem]">
        <h5 className="font-semibold">{objective.title}</h5>
        <p className="mt-1 max-w-[68ch] text-muted">{objective.description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <button className="text-action" onClick={() => setEditing(true)} ref={editButton}>
          <PencilLine size={16} aria-hidden />{t("library.editObjective")}
        </button>
        <Link className="outline-action" href={`/study/${encodeURIComponent(objective.slug)}`}>
          {t("nav.study")}<ArrowRight size={16} aria-hidden />
        </Link>
      </div>
    </div>
  );
}

function Collection({ collection, refresh }: { collection: CollectionWithItemsDto; refresh: () => Promise<void> }) {
  return (
    <article className="panel space-y-5 p-5 sm:p-6">
      <div>
        <h3 className="flex items-center gap-3 text-[1.625rem]">
          <FolderClosed aria-hidden size={23} className="text-brand" />{collection.title}
        </h3>
        {collection.description && <p className="mt-2 max-w-[70ch] text-muted">{collection.description}</p>}
      </div>
      {collection.isAiOverviewOnly && <StatusBanner>{t("library.aiOverviewBadge")}</StatusBanner>}
      <CollectionMaterials collection={collection} refresh={refresh} />
      {(collection.objectives.length > 0 || collection.sources.some((s) => s.status === "ready" || s.status === "needs_review")) && (
        <div className="border-t border-hairline pt-5">
          <h4 className="flex items-center gap-2 font-sans text-base tracking-normal">
            <BookOpen size={18} aria-hidden />{t("library.objectives")}
          </h4>
          {collection.objectives.length === 0 && <p className="mt-2 text-muted">{t("library.noObjectives")}</p>}
          <div className="divide-y divide-hairline">
            {collection.objectives.map((objective) => (
              <Objective key={objective.id} objective={objective} refresh={refresh} />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

export function LibraryView() {
  const [collections, setCollections] = useState<CollectionWithItemsDto[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    try {
      const result = await api.listLibrary();
      if (current === request.current) {
        setCollections(result.collections);
        setError(null);
      }
    } catch (err) {
      if (current === request.current) setError(err);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { request.current++; };
  }, [refresh]);

  const privateCollections = collections?.filter((collection) => !collection.isStarter) ?? [];
  const starters = collections?.filter((collection) => collection.isStarter).flatMap((collection) => collection.objectives) ?? [];
  const sources = privateCollections.flatMap((collection) => collection.sources);
  const queued = sources.some((source) => source.status === "queued");
  const busy = queued || sources.some((source) => source.status === "processing");

  // Uploads and retries already schedule ingestion. Nudge any remaining queued jobs
  // once, then poll only while the library still has work in progress.
  useEffect(() => {
    if (!queued) return;
    const timer = setTimeout(() => {
      api.processJobs().then(refresh).catch(setError);
    }, 1200);
    return () => clearTimeout(timer);
  }, [queued, refresh]);

  useEffect(() => {
    if (!busy || error) return;
    const timer = setTimeout(refresh, 2500);
    return () => clearTimeout(timer);
  }, [busy, collections, error, refresh]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{t("library.heading")}</h1>
        <button className="action" aria-haspopup="dialog" onClick={() => setCreating(true)}>
          <Plus aria-hidden size={19} />{t("library.newCollectionCta")}
        </button>
        <p className="basis-full text-muted">{t("library.subtitle")}</p>
      </div>
      {error != null && <ErrorBanner error={error} onRetry={refresh} />}
      {!collections && !error && <p role="status">{t("app.loading")}</p>}
      {collections && (
        <>
          <section aria-labelledby="private-heading" className="space-y-4">
            <h2 id="private-heading">{t("library.privateHeading")}</h2>
            {privateCollections.length === 0 && (
              <div className="panel flex flex-col items-center gap-3 px-6 py-10 text-center">
                <div className="mb-2 rounded-2xl bg-sage p-4 text-brand">
                  <FolderPlus aria-hidden size={32} />
                </div>
                <h3>{t("library.emptyTitle")}</h3>
                <p className="max-w-[45ch] text-muted">{t("library.emptyDescription")}</p>
                <button className="outline-action mt-2" aria-haspopup="dialog" onClick={() => setCreating(true)}>
                  {t("library.createCollectionCta")}
                </button>
              </div>
            )}
            {privateCollections.map((collection) => (
              <Collection key={collection.id} collection={collection} refresh={refresh} />
            ))}
          </section>
          <StarterUnits objectives={starters} />
        </>
      )}
      {creating && <NewCollection onDismiss={() => setCreating(false)} onCreated={() => {
        setCreating(false);
        void refresh();
      }} />}
    </div>
  );
}
