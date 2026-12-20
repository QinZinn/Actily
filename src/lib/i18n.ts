import enMessages from "@/locales/en.json";

type NestedDict = { [key: string]: string | NestedDict };

const LOCALES: Record<string, NestedDict> = {
  en: enMessages as NestedDict,
};

export function t(key: string, locale = "en", vars?: Record<string, string | number>): string {
  const dict = LOCALES[locale] ?? LOCALES.en;
  const parts = key.split(".");
  let current: string | NestedDict | undefined = dict;
  for (const part of parts) {
    if (!current || typeof current === "string") {
      current = undefined;
      break;
    }
    current = current[part];
  }
  let text = typeof current === "string" ? current : key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
