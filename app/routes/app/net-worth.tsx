import { useFetcher, data, Link } from "react-router";
import { Camera, Landmark } from "lucide-react";
import type { Route } from "./+types/net-worth";
import { getSupabase, getUser } from "~/lib/auth.server";
import { failDb, getProfile, loaderError, ok, str } from "~/lib/finance.server";
import { dec, sum, toChartNumber } from "~/lib/money";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button, buttonClass } from "~/components/ui/button";
import { Card, CardBody, CardHeader } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { EmptyState } from "~/components/ui/empty-state";
import { LinesChart } from "~/components/charts";
import { pctChange } from "~/lib/periods";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.netWorth");

export async function loader({ context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const [now, snapshots, assets, debts, { profile }] = await Promise.all([
    supabase.rpc("net_worth_now", {}),
    supabase.from("net_worth_snapshots").select("*").order("snapshot_date"),
    supabase.from("assets").select("id,name,asset_type,current_value,currency"),
    supabase.from("debts").select("id,name,debt_type,remaining_amount").eq("status", "active"),
    getProfile(supabase, getUser(context).id),
  ]);
  for (const r of [now, snapshots, assets, debts]) if (r.error) loaderError(r.error, "net worth");
  const n = now.data?.[0];
  return {
    totals: { assets: dec(n?.total_assets ?? 0).toFixed(2), liabilities: dec(n?.total_liabilities ?? 0).toFixed(2) },
    snapshots: snapshots.data ?? [],
    assets: (assets.data ?? []).filter((a) => a.currency === profile.currency),
    debts: debts.data ?? [],
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  if (str(form.get("intent")) !== "snapshot") throw data("errors.unknownAction", { status: 400 });
  const { error } = await getSupabase(context).rpc("capture_net_worth_snapshot", {});
  if (error) return failDb(error, "snapshot");
  return ok("netWorth.msg.snapshot", { intent: "snapshot" });
}

export default function NetWorth({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { totals, snapshots, assets, debts } = loaderData;
  const { accounts, profile } = useAppData();
  const { money } = useFormat();
  const fetcher = useFetcher();
  useFetcherToast(fetcher);
  const netWorth = dec(totals.assets).minus(totals.liabilities);
  const prev = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
  const prevNet = prev ? dec(prev.total_assets).minus(prev.total_liabilities) : null;
  const baseAccounts = accounts.filter((a) => a.currency === profile.currency);
  const positive = baseAccounts.filter((a) => dec(a.balance).gt(0));
  const negative = baseAccounts.filter((a) => dec(a.balance).lt(0));

  const assetLines = [
    ...positive.map((a) => ({ name: a.name, kind: t("common.account"), value: a.balance })),
    ...assets.map((a) => ({ name: a.name, kind: t(`assetTypes.${a.asset_type}`), value: String(a.current_value) })),
  ].sort((a, b) => dec(b.value).cmp(a.value));
  const liabilityLines = [
    ...debts.map((d) => ({ name: d.name, kind: t(`debtTypes.${d.debt_type}`), value: String(d.remaining_amount) })),
    ...negative.map((a) => ({ name: a.name, kind: t("netWorth.accountBalance"), value: dec(a.balance).abs().toFixed(2) })),
  ].sort((a, b) => dec(b.value).cmp(a.value));

  return (
    <>
      <PageHeader
        title={t("nav.netWorth")}
        description={t("netWorth.description", { currency: profile.currency })}
        actions={
          <Button onClick={() => fetcher.submit({ intent: "snapshot" }, { method: "post" })} loading={fetcher.state !== "idle"}>
            <Camera /> {t("netWorth.takeSnapshot")}
          </Button>
        }
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label={t("nav.netWorth")}
          value={<span className={netWorth.isNegative() ? "text-danger" : ""}>{money(netWorth)}</span>}
          change={prevNet ? pctChange(netWorth.toNumber(), prevNet.toNumber()) : null}
          changeLabel={prev ? t("netWorth.vsPrevious") : undefined}
        />
        <StatCard label={t("netWorth.totalAssets")} value={money(totals.assets)} />
        <StatCard label={t("netWorth.totalLiabilities")} value={money(totals.liabilities)} />
      </div>
      <Card className="mt-4">
        <CardHeader title={t("netWorth.overTime")} description={t("netWorth.fromSnapshots")} />
        <CardBody>
          {snapshots.length === 0 ? (
            <EmptyState
              icon={Landmark}
              title={t("netWorth.noSnapshots")}
              description={t("netWorth.noSnapshotsText")}
              action={
                <Button onClick={() => fetcher.submit({ intent: "snapshot" }, { method: "post" })}>
                  <Camera /> {t("netWorth.takeSnapshot")}
                </Button>
              }
              className="py-8"
            />
          ) : (
            <LinesChart
              data={snapshots.map((s) => ({
                date: s.snapshot_date,
                net: toChartNumber(dec(s.total_assets).minus(s.total_liabilities)),
                assets: toChartNumber(s.total_assets),
                liabilities: toChartNumber(s.total_liabilities),
              }))}
              xKey="date"
              series={[
                { key: "net", name: t("nav.netWorth") },
                { key: "assets", name: t("netWorth.assets"), color: "var(--chart-2)" },
                { key: "liabilities", name: t("netWorth.liabilities"), color: "var(--chart-3)" },
              ]}
              format={(v) => money(v)}
              compactFormat={(v) => money(v, undefined, { compact: true })}
              height={280}
            />
          )}
        </CardBody>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {(
          [
            [t("netWorth.assets"), assetLines, sum(assetLines.map((l) => l.value)), "/assets"],
            [t("netWorth.liabilities"), liabilityLines, sum(liabilityLines.map((l) => l.value)), "/debts"],
          ] as const
        ).map(([title, lines, total, href]) => (
          <Card key={title}>
            <CardHeader
              title={title}
              description={money(total)}
              action={
                <Link to={href} className={buttonClass("ghost", "sm")}>
                  {t("common.manage")}
                </Link>
              }
            />
            <CardBody className="pt-3">
              {lines.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">{t("common.nothingYet")}</p>
              ) : (
                <ul className="divide-y divide-border">
                  {lines.map((l) => (
                    <li key={`${l.kind}-${l.name}`} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{l.name}</span>
                        <span className="text-xs text-muted-foreground">{l.kind}</span>
                      </span>
                      <span className="tabular font-medium">{money(l.value)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        ))}
      </div>
    </>
  );
}
