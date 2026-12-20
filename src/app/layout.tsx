import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Crimson_Pro } from "next/font/google";
import { AppShell } from "@/components/shell/AppShell";
import { t } from "@/lib/i18n";
import "./globals.css";

const body = Atkinson_Hyperlegible_Next({
  subsets: ["latin"],
  variable: "--actily-body",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Arial", "sans-serif"],
});
const editorial = Crimson_Pro({ subsets: ["latin"], variable: "--actily-editorial", display: "swap" });

export const metadata: Metadata = {
  title: { default: t("app.name"), template: `%s · ${t("app.name")}` },
  description: t("app.tagline"),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${body.variable} ${editorial.variable}`}>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
