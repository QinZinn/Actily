import { ReviewView } from "@/components/review/ReviewView";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.review") };

export default function ReviewPage() {
  return <ReviewView />;
}
