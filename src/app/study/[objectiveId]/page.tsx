import { StudyWorkspace } from "@/components/study/StudyWorkspace";
import { t } from "@/lib/i18n";

export const metadata = { title: t("nav.study") };

export default async function ObjectivePage({ params, searchParams }: {
  params: Promise<{ objectiveId: string }>;
  searchParams: Promise<{ sessionId?: string | string[] }>;
}) {
  const { objectiveId } = await params;
  const { sessionId } = await searchParams;
  const id = Array.isArray(sessionId) ? sessionId[0] : sessionId;
  return <StudyWorkspace key={id || objectiveId} objectiveId={objectiveId} sessionId={id} />;
}
