import { Download, Trash2 } from "lucide-react";
import { useState } from "react";
import { useAuth } from "@/components/shell/AppShell";
import { removeUserDrafts } from "@/components/study/useSessionDraft";
import { useAction } from "@/components/ui/LoadView";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type UserDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";

const languages = ["en", "es", "fr", "de", "vi", "ja", "pt", "zh", "ko", "th"];

function DeleteAccount({ userId, dismiss }: { userId: string; dismiss: () => void }) {
  const { run, error, pending } = useAction();

  function confirm() {
    void run(async () => {
      const { deleted } = await api.deleteAccount();
      if (!deleted) throw new Error();
      removeUserDrafts(userId);
      window.location.replace("/today");
    });
  }

  return (
    <Modal title={t("insights.deleteAccountCta")} onDismiss={dismiss}>
      <p>{t("insights.deleteWarning")}</p>
      {error != null && <ErrorBanner error={error} />}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button className="outline-action" data-initial-focus onClick={dismiss}>{t("app.cancel")}</button>
        <button className="danger-action" disabled={pending} onClick={confirm}>
          {t(pending ? "insights.deleting" : "insights.confirmDelete")}
        </button>
      </div>
    </Modal>
  );
}

export function Preferences({ user }: { user: UserDto }) {
  const { refreshUser } = useAuth();
  const { run, error, pending } = useAction();
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <section className="panel space-y-5 p-5 sm:p-6" id="preferences" aria-labelledby="preferences-heading" tabIndex={-1}>
      <h2 id="preferences-heading">{t("insights.settingsHeading")}</h2>
      <form className="space-y-4" onChange={() => setSaved(false)} onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const value = (key: string) => String(values.get(key) || "").trim();
        void run(async () => {
          setSaved(false);
          await api.updatePreferences({
            interfaceLanguage: value("interfaceLanguage"), studyLanguage: value("studyLanguage"),
            grade: value("grade") || null, country: value("country") || null,
            schoolAffiliation: value("schoolAffiliation") || null,
          });
          await refreshUser();
          setSaved(true);
        });
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          {(["interfaceLanguage", "studyLanguage"] as const).map((key) =>
            <label className="field-label" key={key}>
              {t(key === "interfaceLanguage" ? "insights.interfaceLangLabel" : "insights.studyLangLabel")}
              <select className="field" name={key} defaultValue={user[key]} disabled={pending} aria-describedby="language-note">
                {!languages.includes(user[key]) && <option value={user[key]}>{user[key]}</option>}
                {languages.map((language) => <option key={language} value={language}>{t(`insights.languages.${language}`)}</option>)}
              </select>
            </label>)}
        </div>
        <p id="language-note" className="max-w-[70ch] text-sm text-muted">{t("insights.languageNote")}</p>
        <div className="grid gap-4 md:grid-cols-3">
          {([["grade", "gradeLabel", 80], ["country", "countryLabel", 80], ["schoolAffiliation", "schoolLabel", 160]] as const)
            .map(([name, label, max]) => <label className="field-label" key={name}>
              {t(`insights.${label}`)}
              <input name={name} className="field" readOnly={pending} defaultValue={user[name] ?? ""} maxLength={max} />
            </label>)}
        </div>
        {error != null && <ErrorBanner error={error} />}
        {saved && <StatusBanner variant="success">{t("insights.saved")}</StatusBanner>}
        <button className="action" disabled={pending}>{t(pending ? "app.saving" : "insights.save")}</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-5">
        <a className="outline-action" href="/api/auth/export" download>
          <Download aria-hidden size={17} />{t("insights.exportDataCta")}
        </a>
        <button className="text-action text-danger" disabled={pending} aria-haspopup="dialog" onClick={() => setConfirming(true)}>
          <Trash2 aria-hidden size={17} />{t("insights.deleteAccountCta")}
        </button>
      </div>
      {confirming && <DeleteAccount userId={user.id} dismiss={() => setConfirming(false)} />}
    </section>
  );
}
