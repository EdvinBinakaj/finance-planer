import { getI18n, normalizeLang, type Lang } from "./i18n";

type AnyMatch = { id: string; loaderData?: unknown; data?: unknown } | undefined;

/** UI language for meta(): the signed-in user's profile language, else the root loader's guess. */
export function langFromMatches(matches: readonly AnyMatch[]): Lang {
  const get = (id: string) => {
    const m = matches.find((x) => x?.id === id);
    return (m?.loaderData ?? m?.data) as Record<string, unknown> | undefined;
  };
  const profile = get("routes/app/layout")?.profile as { locale?: string } | undefined;
  return normalizeLang(profile?.locale ?? (get("root")?.lang as string | undefined));
}

/** `<title>` for a page: translated key + product name. */
export function pageTitle(matches: readonly AnyMatch[], key: string) {
  const t = getI18n(langFromMatches(matches)).t;
  return [{ title: `${t(key as never)} — Ledgerly` }];
}
