import { StudyChooser } from "@/components/study/StudyChooser";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.study") };

export default function StudyPage() {
  return <StudyChooser />;
}
