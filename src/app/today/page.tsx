import { TodayView } from "@/components/today/TodayView";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.today") };

export default function TodayPage() {
  return <TodayView />;
}
