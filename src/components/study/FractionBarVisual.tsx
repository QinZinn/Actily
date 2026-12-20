import { useId } from "react";
import { formatLocalNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import type { VisualAidPayload } from "@/lib/types/domain";

export function FractionBarVisual({ visual }: { visual: VisualAidPayload }) {
  const id = useId();
  const bars = visual.bars.filter(({ numerator, denominator }) =>
    Number.isInteger(denominator) && denominator > 0 && Number.isInteger(numerator) && numerator >= 0);
  if (!bars.length) return null;
  const wholes = Math.max(1, ...bars.map((bar) => Math.ceil(bar.numerator / bar.denominator)));

  return (
    <figure className="mt-4 max-w-lg space-y-3 rounded-xl border border-hairline bg-surface p-4">
      <p className="font-semibold">{visual.title}</p>
      {bars.map(({ label, numerator, denominator }, index) => {
        const fraction = `${formatLocalNumber(numerator)}/${formatLocalNumber(denominator)}`;
        const divisions = denominator * wholes;
        const pattern = `${id}-parts-${index}`;
        return (
          <div key={pattern} className="grid grid-cols-[4rem_1fr] items-center gap-2">
            <span className="font-serif text-xl font-semibold tabular-nums">{fraction}</span>
            <svg role="img" viewBox="0 0 302 30" className="w-full"
              aria-label={t("study.teach.shaded", "en", {
                label, numerator: formatLocalNumber(numerator), denominator: formatLocalNumber(denominator),
              })}>
              <defs>
                <pattern id={pattern} x="1" width={300 / divisions} height="30" patternUnits="userSpaceOnUse">
                  <path d="M0 0V30" stroke="currentColor" strokeWidth="5" className="text-ink" />
                  <path d="M0 0V30" stroke="currentColor" strokeWidth="2.5" className="text-surface" />
                </pattern>
              </defs>
              <rect x="1" y="1" width="300" height="28" className="fill-new-bg" />
              <rect x="1" y="1" width={300 * numerator / divisions} height="28"
                className={index % 2 ? "fill-blue-ink" : "fill-brand"} />
              <rect x="1" y="1" width="300" height="28" fill={`url(#${pattern})`} className="stroke-ink" />
            </svg>
          </div>
        );
      })}
      <figcaption className="text-sm text-muted">{visual.caption}</figcaption>
    </figure>
  );
}
