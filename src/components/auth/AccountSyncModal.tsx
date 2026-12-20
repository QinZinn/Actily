"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/StatusBanner";
import { api, type UserDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";

const tabs = ["createAccount", "signIn"] as const;
type Tab = (typeof tabs)[number];

export function AccountSyncModal({ onDismiss, onAuthenticated }: {
  onDismiss: () => void;
  onAuthenticated: (user: UserDto) => void;
}) {
  const [tab, setTab] = useState<Tab>("createAccount");
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const registering = tab === "createAccount";

  function selectTab(next: Tab) {
    if (next === tab) return;
    setTab(next);
    setConsent(false);
    setError(null);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    const next = {
      ArrowLeft: tabs[registering ? 1 : 0],
      ArrowRight: tabs[registering ? 1 : 0],
      Home: tabs[0],
      End: tabs[1],
    }[event.key];
    if (!next || pending) return;
    event.preventDefault();
    selectTab(next);
    document.getElementById(next)?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const credentials = {
      email: String(fields.get("email")).trim(),
      password: String(fields.get("password")),
      syncGuestConsent: consent,
    };
    setError(null);
    setPending(true);
    try {
      const { user } = registering
        ? await api.register({ ...credentials, displayName: String(fields.get("displayName")).trim() || undefined })
        : await api.login(credentials);
      onAuthenticated(user);
    } catch (err) {
      setError(err);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title={t("auth.syncAccountCta")} onDismiss={onDismiss}>
      <div role="tablist" aria-label={t("auth.account")} className="mb-5 grid grid-cols-2 rounded-xl bg-rail p-1">
        {tabs.map((name) => (
          <button key={name} type="button" role="tab" id={name} aria-controls="auth-form"
            disabled={pending} aria-selected={name === tab} tabIndex={name === tab ? 0 : -1}
            className="min-h-11 rounded-lg px-1 font-semibold text-muted aria-selected:bg-surface aria-selected:text-brand-deep aria-selected:shadow-sm"
            onClick={() => selectTab(name)} onKeyDown={navigate}>
            {t(`auth.${name}`)}
          </button>
        ))}
      </div>
      <form role="tabpanel" aria-labelledby={tab} id="auth-form" onSubmit={submit} className="grid gap-4">
        <label className="field-label">
          {t("auth.emailLabel")}
          <input className="field" autoComplete="email" data-initial-focus type="email" name="email" required />
        </label>
        <label className="field-label">
          {t("auth.passwordLabel")}
          <input className="field" key={tab} name="password" type="password" required
            minLength={registering ? 8 : 1} autoComplete={registering ? "new-password" : "current-password"} />
          {registering && <span className="font-normal text-muted">{t("auth.passwordHint")}</span>}
        </label>
        {registering && (
          <label className="field-label">
            {t("auth.displayNameLabel")}
            <input className="field" name="displayName" maxLength={120} autoComplete="name" />
          </label>
        )}
        <div className="space-y-3 rounded-xl bg-rail p-4 text-[0.9375rem]">
          <p id="guest-storage">{t("auth.guestStorage")}</p>
          <label className="flex min-h-11 items-start gap-3 font-semibold">
            <input type="checkbox" name="syncGuestConsent" aria-describedby="guest-storage"
              className="mt-0.5 size-5 shrink-0" checked={consent} disabled={pending}
              onChange={(event) => setConsent(event.target.checked)} />
            {t("auth.consentSyncLabel")}
          </label>
          {!consent && <p className="text-help">{t("auth.syncWarning")}</p>}
        </div>
        {error != null && <ErrorBanner error={error} />}
        <button type="submit" className="action" disabled={pending}>
          {pending ? t("app.loading") : t(`auth.${tab}`)}
        </button>
      </form>
    </Modal>
  );
}
