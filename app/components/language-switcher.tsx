import { useFetcher } from "react-router";
import { Languages } from "lucide-react";
import { LANG_LABELS, LANGS } from "~/lib/i18n";
import { useLang, useT } from "~/hooks/use-i18n";

/** Language picker for pages shown before sign-in. */
export function LanguageSwitcher() {
  const t = useT();
  const current = useLang();
  const fetcher = useFetcher();
  const pending = fetcher.formData?.get("lang");
  return (
    <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Languages className="size-3.5" aria-hidden />
      <span className="sr-only">{t("common.language")}</span>
      <select
        value={typeof pending === "string" ? pending : current}
        onChange={(e) => fetcher.submit({ lang: e.target.value }, { method: "post", action: "/api/language" })}
        className="cursor-pointer rounded-md bg-transparent py-1 pr-1 text-xs text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {LANGS.map((l) => (
          <option key={l} value={l}>
            {LANG_LABELS[l]}
          </option>
        ))}
      </select>
    </label>
  );
}
