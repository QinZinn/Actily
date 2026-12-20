import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ObjectiveDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";

function UnitArt({ math }: { math: boolean }) {
  return (
    <svg viewBox="0 0 88 88" aria-hidden className={`size-16 rounded-xl sm:size-20 ${math ? "bg-recheck-bg" : "bg-blue-wash"}`}>
      {math ? (
        <g stroke="#814128" strokeWidth="1.5" strokeLinejoin="round">
          <path fill="#fff7ec" d="M38 18A27 27 0 1 0 65 45H38Z"/>
          <path fill="#d57e4f" d="M38 45V18A27 27 0 0 0 11 45Z"/>
          <path fill="#efac72" d="M46 10v27h27A27 27 0 0 0 46 10Z"/>
          <path d="M38 45 19 64m19-19v27m0-27 19 19"/>
        </g>
      ) : (
        <g stroke="#395c83" strokeWidth="1.65" strokeLinecap="round">
          <path opacity=".2" d="M19 34h52M19 51h52M37 17v52M54 17v52"/>
          <path d="M18 16v54h55" fill="none"/>
          <path strokeDasharray="4 4" d="M25 61 70 20"/>
          <g fill="#537ba3">
            <circle cx="27" cy="48" r="3"/><circle cx="39" cy="58" r="3"/>
            <circle cx="51" cy="29" r="3"/><circle cx="62" cy="41" r="3"/>
            <circle cx="40" cy="39" r="3"/><circle cx="66" cy="17" r="3"/>
          </g>
        </g>
      )}
    </svg>
  );
}

type Starter = Pick<ObjectiveDto, "id" | "slug" | "title" | "domain">;

export function StarterUnits({ objectives }: { objectives: Starter[] }) {
  if (!objectives.length) return null;
  const units = [...objectives].sort((a, b) => a.slug.localeCompare(b.slug));
  return (
    <section aria-labelledby="starter-heading">
      <h2 id="starter-heading" className="mb-4">{t("today.unitHeading")}</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:gap-6">
        {units.map((objective) => {
          const math = objective.domain === "math_fractions";
          return (
            <Link key={objective.id} href={`/study/${encodeURIComponent(objective.slug)}`}
              aria-label={`${t("today.startUnitCta")} · ${objective.title}`}
              className="panel group flex items-center gap-4 p-4 hover:border-brand hover:shadow-sm xl:gap-5 xl:p-5">
              <UnitArt math={math} />
              <div className="min-w-0 flex-1">
                <p className={`eyebrow mb-1 ${math ? "text-recheck" : "text-blue-ink"}`}>
                  {t(math ? "today.math" : "today.reasoning")}
                </p>
                <h3 className="group-hover:text-brand">{objective.title}</h3>
              </div>
              <ArrowUpRight size={21} aria-hidden className="text-brand" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
