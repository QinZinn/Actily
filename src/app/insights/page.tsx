import { InsightsView } from "@/components/insights/InsightsView";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.insights") };

export default function InsightsPage() {
  return <InsightsView />;
}
