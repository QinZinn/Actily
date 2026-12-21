import { AlertCircle, CircleCheck, Info, WifiOff } from "lucide-react";
import { ApiClientError } from "@/lib/api-client";
import { t } from "@/lib/i18n";

const variants = {
  info: { icon: Info, style: "bg-wash text-brand-deep" },
  success: { icon: CircleCheck, style: "bg-independent-bg text-independent" },
  offline: { icon: WifiOff, style: "bg-help-bg text-help" },
  warning: { icon: AlertCircle, style: "bg-help-bg text-help" },
  error: { icon: AlertCircle, style: "bg-danger-bg text-danger" },
};

type BannerProps = {
  variant?: keyof typeof variants;
  title?: string;
  children?: React.ReactNode;
  onRetry?: () => void;
};

export function StatusBanner({ variant = "info", title, children, onRetry }: BannerProps) {
  const { icon: Icon, style } = variants[variant];
  return (
    <div role={variant === "error" ? "alert" : "status"}
      className={`flex flex-wrap items-start gap-x-3 rounded-xl p-4 ${style}`}>
      <Icon aria-hidden size={20} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-bold">{title}</p>}
        {children}
        {onRetry && (
          <button type="button" className="text-action block text-inherit underline" onClick={onRetry}>
            {t("app.retry")}
          </button>
        )}
      </div>
    </div>
  );
}

export function ErrorBanner({ error, onRetry, aiMessage }: {
  error: unknown;
  onRetry?: () => void;
  aiMessage?: string;
}) {
  if (error instanceof ApiClientError && error.isAiUnavailable) {
    return (
      <StatusBanner variant="warning" title={t("app.aiUnavailableTitle")} onRetry={onRetry}>
        <p>{aiMessage ?? t("app.aiUnavailableBody")}</p>
      </StatusBanner>
    );
  }
  const message =
    error instanceof ApiClientError &&
    (error.status < 500 ||
      error.code === "MISSING_AUTH_SECRET" ||
      error.code === "SERVER_MISCONFIGURED")
      ? error.message
      : t(error instanceof TypeError ? "app.connectionError" : "app.serverError");
  return <StatusBanner variant="error" onRetry={onRetry}>{message}</StatusBanner>;
}
