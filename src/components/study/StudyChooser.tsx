"use client";

import { ArrowUpRight, LibraryBig } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LoadView } from "@/components/ui/LoadView";
import { StarterUnits } from "@/components/ui/StarterUnits";
import { api, type StudySessionDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import { sessionHref } from "./sessionHref";

async function loadChoices() {
  const { lastSession, starterObjectives } = await api.getToday();
  if (lastSession?.status === "active" || lastSession?.status === "paused") {
    return { resume: lastSession } as const;
  }
  const { collections } = await api.listLibrary();
  const personal = collections.filter((collection) => !collection.isStarter)
    .flatMap((collection) => collection.objectives
      .filter((objective) => objective.status !== "archived")
      .map((objective) => ({ collection: collection.title, objective })));
  return { starterObjectives, personal } as const;
}

function Resume({ session }: { session: StudySessionDto }) {
  const router = useRouter();
  useEffect(() => { router.replace(sessionHref(session)); }, [router, session]);
  return <p role="status">{t("app.loading")}</p>;
}

export function StudyChooser() {
  return (
    <div className="space-y-7">
      <h1>{t("nav.study")}</h1>
      <LoadView load={loadChoices}>{({ resume, starterObjectives, personal }) => resume
        ? <Resume session={resume} />
        : <>
          <StarterUnits objectives={starterObjectives} />
          <section aria-labelledby="personal-title">
            <h2 id="personal-title" className="mb-4">{t("study.personal")}</h2>
            {personal.length ? (
              <div className="grid gap-4 md:grid-cols-2 xl:gap-6">
                {personal.map(({ collection, objective }) => (
                  <Link href={`/study/${encodeURIComponent(objective.slug)}`} key={objective.id}
                    className="panel flex items-center justify-between gap-4 p-5 hover:border-brand">
                    <div>
                      <p className="mb-1 text-sm font-semibold text-muted">{collection}</p>
                      <h3>{objective.title}</h3>
                    </div>
                    <ArrowUpRight size={20} aria-hidden className="text-brand" />
                  </Link>
                ))}
              </div>
            ) : (
              <div className="panel p-5">
                <p className="text-muted">{t("library.emptyDescription")}</p>
                <Link href="/library" className="text-action mt-2"><LibraryBig aria-hidden size={18} />{t("nav.library")}</Link>
              </div>
            )}
          </section>
        </>}
      </LoadView>
    </div>
  );
}
