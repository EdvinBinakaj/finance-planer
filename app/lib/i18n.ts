import i18next, { type i18n as I18n } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "~/locales/en";
import de from "~/locales/de";
import sq from "~/locales/sq";

/**
 * Internationalisation (i18next). Translations are bundled (no network
 * fetch), so an instance initialises synchronously on the server and in the
 * browser. Each language gets its own cached instance that never switches
 * language, which keeps concurrent server renders independent.
 */

export const LANGS = ["en", "de", "sq"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";
export const LANG_COOKIE = "fp-lang";

export const LANG_LABELS: Record<Lang, string> = { en: "English", de: "Deutsch", sq: "Shqip" };

/** BCP-47 locale used for Intl date formatting (month and weekday names). */
export const INTL_LOCALE: Record<Lang, string> = { en: "en-US", de: "de-DE", sq: "sq-AL" };

export const resources = { en: { translation: en }, de: { translation: de }, sq: { translation: sq } } as const;

export function normalizeLang(value: string | null | undefined): Lang {
  const v = (value ?? "").toLowerCase().split(/[-_]/)[0];
  return (LANGS as readonly string[]).includes(v) ? (v as Lang) : DEFAULT_LANG;
}

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/** Pick the best supported language from an Accept-Language header. */
export function negotiateLang(header: string | null | undefined): Lang {
  if (!header) return DEFAULT_LANG;
  const ranked = header
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { tag: tag.toLowerCase().split("-")[0], q: q ? Number(q.split("=")[1]) || 0 : 1 };
    })
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) if (isLang(tag)) return tag;
  return DEFAULT_LANG;
}

export function readLangCookie(cookieHeader: string | null | undefined): Lang | null {
  const match = (cookieHeader ?? "").match(new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=([^;]+)`));
  return match && isLang(match[1]) ? match[1] : null;
}

export function langCookie(lang: Lang, secure: boolean) {
  return `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure ? "; Secure" : ""}`;
}

const instances = new Map<Lang, I18n>();

export function getI18n(lang: Lang): I18n {
  let inst = instances.get(lang);
  if (!inst) {
    inst = i18next.createInstance();
    inst.use(initReactI18next).init({
      lng: lang,
      fallbackLng: DEFAULT_LANG,
      supportedLngs: [...LANGS],
      resources,
      initAsync: false,
      interpolation: { escapeValue: false }, // React escapes already
      returnNull: false,
    });
    instances.set(lang, inst);
  }
  return inst;
}
