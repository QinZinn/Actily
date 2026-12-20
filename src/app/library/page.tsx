import { LibraryView } from "@/components/library/LibraryView";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.library") };

export default function LibraryPage() {
  return <LibraryView />;
}
