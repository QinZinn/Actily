import { Circle, CircleCheck, LifeBuoy, RefreshCw } from "lucide-react";
import type { EvidenceDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";
import type { EvidenceDimension, EvidenceState } from "@/lib/types/domain";

const dimensions = ["recall", "explanation", "transfer", "retention"] as const;
const icons = {
  not_attempted: Circle,
  with_help: LifeBuoy,
  independent: CircleCheck,
  needs_recheck: RefreshCw,
};

type Evidence = Record<EvidenceDimension, EvidenceState> | Pick<EvidenceDto, `${EvidenceDimension}State`>;

export function EvidenceBadges({ evidence }: { evidence: Evidence }) {
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-3">
      {dimensions.map((dimension) => {
        const state = "recallState" in evidence ? evidence[`${dimension}State`] : evidence[dimension];
        const Icon = icons[state];
        return (
          <div key={dimension}>
            <dt className="mb-1 text-sm font-semibold">{t(`evidence.dimensions.${dimension}`)}</dt>
            <dd className="badge" data-state={state}>
              <Icon aria-hidden size={15} />
              {t(`evidence.states.${state}`)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
