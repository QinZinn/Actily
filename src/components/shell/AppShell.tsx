"use client";

import {
  BookOpen, ChartNoAxesColumn, CloudUpload, Layers3, LibraryBig, LogOut, Sun, UserRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode,
} from "react";
import { AccountSyncModal } from "@/components/auth/AccountSyncModal";
import { ErrorBanner, StatusBanner } from "@/components/ui/StatusBanner";
import { api, type UserDto } from "@/lib/api-client";
import { t } from "@/lib/i18n";

type Auth = {
  user: UserDto | null;
  error: unknown;
  refreshUser: () => Promise<void>;
  openAuthModal: () => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth requires AuthProvider");
  return auth;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDto | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const request = useRef<Promise<void> | null>(null);

  // Resolve the guest cookie once before any page can initialize a competing session.
  const refreshUser = useCallback(() => {
    if (!request.current) {
      setError(null);
      request.current = api.getMe()
        .then(({ user }) => setUser(user))
        .catch(setError)
        .finally(() => { request.current = null; });
    }
    return request.current;
  }, []);

  useEffect(() => { void refreshUser(); }, [refreshUser]);

  async function logout() {
    try {
      await api.logout();
      setUser(null);
      await refreshUser();
    } catch (err) {
      setError(err);
    }
  }

  return (
    <AuthContext.Provider value={{ user, error, refreshUser, openAuthModal: () => setAuthOpen(true), logout }}>
      {children}
      {authOpen && user?.isGuest && (
        <AccountSyncModal onDismiss={() => setAuthOpen(false)}
          onAuthenticated={(account) => {
            setAuthOpen(false);
            setUser(account);
            setError(null);
          }} />
      )}
    </AuthContext.Provider>
  );
}

const destinations = [
  ["today", Sun],
  ["library", LibraryBig],
  ["study", BookOpen],
  ["review", Layers3],
  ["insights", ChartNoAxesColumn],
] as const;

function Brand() {
  return (
    <Link href="/today" className="inline-flex min-h-11 items-center gap-2.5 font-serif text-3xl font-semibold tracking-tight text-brand-deep lg:ml-3 lg:text-[2.125rem]">
      <svg aria-hidden viewBox="0 0 40 40" className="size-9 lg:size-10" fill="currentColor">
        <path className="text-sun" d="M11 18a9 9 0 0 1 18 0l-9 6z" />
        <path d="M3 14q11 2 16 10v11Q13 28 3 27zm34 0q-11 2-16 10v11q6-7 16-8z"/>
        <path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M2 31q8 0 14 5m22-5q-8 0-14 5"/>
      </svg>
      {t("app.name")}
    </Link>
  );
}

function Navigation() {
  const path = usePathname();
  return (
    <nav aria-label={t("nav.label")} className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-hairline bg-rail px-1 pt-1 pb-[calc(.25rem+env(safe-area-inset-bottom))] lg:static lg:mt-10 lg:grid-cols-1 lg:gap-1.5 lg:border-0 lg:p-0">
      {destinations.map(([name, Icon]) => (
        <Link key={name} href={`/${name}`} aria-current={path.split("/")[1] === name ? "page" : undefined}
          className="flex min-h-15 flex-col items-center justify-center gap-1 rounded-xl text-[0.8125rem] font-medium text-muted hover:bg-black/4 focus-visible:outline-offset-[-3px] aria-[current]:bg-sage aria-[current]:font-bold aria-[current]:text-brand-deep lg:min-h-12 lg:flex-row lg:justify-start lg:gap-3.5 lg:px-4 lg:text-[1.0625rem] lg:focus-visible:outline-offset-2">
          <Icon aria-hidden size={21} />
          {t(`nav.${name}`)}
        </Link>
      ))}
    </nav>
  );
}

function Account() {
  const { user, openAuthModal, logout } = useAuth();
  const [pending, setPending] = useState(false);
  if (!user) return null;
  const name = user.isGuest ? t("auth.guestBadge") : user.displayName || user.email;
  return (
    <div className="flex min-w-0 items-center gap-2 lg:mt-auto lg:flex-col lg:items-stretch lg:gap-4 lg:border-t lg:border-hairline lg:pt-5">
      <div className="hidden items-center gap-3 px-1 font-semibold lg:flex">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface text-brand">
          <UserRound size={19} aria-hidden />
        </span>
        {name}
      </div>
      {user.isGuest ? (
        <button className="outline-action border-transparent bg-transparent px-1 py-1 text-sm lg:w-full lg:border-control lg:bg-surface lg:px-2 lg:text-base" onClick={openAuthModal} aria-haspopup="dialog">
          <CloudUpload aria-hidden size={18} />
          <span className="text-left">
            <span className="block text-xs font-normal text-muted lg:hidden">{name}</span>
            {t("auth.syncAccountCta")}
          </span>
        </button>
      ) : (
        <button className="text-action" disabled={pending}
          onClick={async () => { setPending(true); await logout(); setPending(false); }}>
          <LogOut size={18} aria-hidden />
          {t("auth.signOut")}
        </button>
      )}
    </div>
  );
}

function Workspace({ children }: { children: ReactNode }) {
  const { user, error, refreshUser } = useAuth();
  const [offline, setOffline] = useState(false);
  const pathname = usePathname();
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (pathname !== previousPath.current && previousPath.current !== "/") {
      document.getElementById("main")?.focus({ preventScroll: true });
    }
    previousPath.current = pathname;
  }, [pathname]);
  useEffect(() => {
    const update = () => {
      setOffline(!navigator.onLine);
      if (navigator.onLine && !user) void refreshUser();
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [user, refreshUser]);

  return (
    <>
      <a href="#main" className="action fixed top-3 left-3 z-30 -translate-y-[200%] focus:translate-y-0">
        {t("app.skipToContent")}
      </a>
      <header className="flex items-center justify-between gap-3 border-b border-hairline bg-rail px-4 py-2 lg:fixed lg:inset-y-0 lg:left-0 lg:w-56 lg:flex-col lg:items-stretch lg:justify-start lg:overflow-y-auto lg:border-r lg:border-b-0 lg:px-5 lg:py-8 xl:w-60">
        <Brand />
        <Navigation />
        <Account />
      </header>
      <main id="main" tabIndex={-1} className="min-w-0 pb-[calc(6rem+env(safe-area-inset-bottom))] focus:outline-none lg:ml-56 lg:pb-0 xl:ml-60">
        <div className="mx-auto max-w-[76rem] px-4 py-6 sm:px-8 sm:py-9 xl:px-14 xl:py-11">
          {offline && <div className="mb-5"><StatusBanner variant="offline">{t("app.offlineBanner")}</StatusBanner></div>}
          {error != null && <div className="mb-5"><ErrorBanner error={error} onRetry={user ? undefined : refreshUser} /></div>}
          {user ? <div key={user.id}>{children}</div> : error == null && <p role="status">{t("app.loading")}</p>}
        </div>
      </main>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return <AuthProvider><Workspace>{children}</Workspace></AuthProvider>;
}
