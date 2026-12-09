import { useState } from "react";
import { Link, useFetcher, useNavigate, useSearchParams, data } from "react-router";
import { Car, Gem, Home, LineChart as LineIcon, MoreHorizontal, Banknote, Pencil, Plus, Trash2, TrendingUp, History } from "lucide-react";
import type { Route } from "./+types/assets";
import { getSupabase, getUser } from "~/lib/auth.server";
import { fail, failDb, getProfile, invalid, loaderError, ok, str } from "~/lib/finance.server";
import { ASSET_TYPES, AssetSchema, AssetValueSchema, parseForm, uuid } from "~/lib/validation";
import type { AssetRow } from "~/lib/database.types";
import { dec, sum, toChartNumber, toMoneyString } from "~/lib/money";
import { today } from "~/lib/dates";
import { useAppData, useFormat } from "~/hooks/use-app-data";
import { fieldErrors, useFetcherToast } from "~/hooks/use-fetcher-toast";
import { PageHeader } from "~/components/ui/page-header";
import { Button, buttonClass } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { StatCard } from "~/components/ui/stat-card";
import { EmptyState } from "~/components/ui/empty-state";
import { Dialog } from "~/components/ui/dialog";
import { Field, Input, Select, Textarea } from "~/components/ui/input";
import { Dropdown, DropdownItem, DropdownSeparator } from "~/components/ui/dropdown";
import { ConfirmAction } from "~/components/ui/confirm-dialog";
import { Badge } from "~/components/ui/badge";
import { LinesChart } from "~/components/charts";
import { CURRENCIES } from "~/lib/money";
import { useT } from "~/hooks/use-i18n";
import { pageTitle } from "~/lib/meta";

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, "nav.assets");

const TYPE_META = {
  property: { icon: Home },
  vehicle: { icon: Car },
  investment: { icon: TrendingUp },
  cash: { icon: Banknote },
  other: { icon: Gem },
} as const;

export async function loader({ request, context }: Route.LoaderArgs) {
  const supabase = getSupabase(context);
  const assetId = new URL(request.url).searchParams.get("asset");
  const [assets, debts, { profile }] = await Promise.all([
    supabase.from("assets").select("*").order("asset_type").order("name"),
    supabase.from("debts").select("remaining_amount").eq("status", "active"),
    getProfile(supabase, getUser(context).id),
  ]);
  if (assets.error) loaderError(assets.error, "assets");
  if (debts.error) loaderError(debts.error, "debts");
  let valuations = null;
  if (assetId && uuid.safeParse(assetId).success) {
    const v = await supabase.from("asset_valuations").select("*").eq("asset_id", assetId).order("valued_on");
    if (v.error) loaderError(v.error, "valuations");
    valuations = v.data ?? [];
  }
  return {
    assets: assets.data ?? [],
    liabilities: sum((debts.data ?? []).map((d) => d.remaining_amount)).toFixed(2),
    base: profile.currency,
    assetId: valuations ? assetId : null,
    valuations,
  };
}

export async function action({ request, context }: Route.ActionArgs) {
  const supabase = getSupabase(context);
  const user = getUser(context);
  const form = await request.formData();
  const intent = str(form.get("intent"));
  if (intent === "create" || intent === "update") {
    const parsed = parseForm(AssetSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    if (intent === "create") {
      const { error } = await supabase.from("assets").insert({ ...parsed.data, user_id: user.id });
      if (error) return failDb(error, intent);
      return ok("assets.msg.created", { intent });
    }
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { current_value, ...rest } = parsed.data;
    const { error } = await supabase.from("assets").update(rest).eq("id", id.data);
    if (error) return failDb(error, intent);
    const { error: vErr } = await supabase.rpc("record_asset_value", { p_asset: id.data, p_value: current_value, p_date: today() });
    if (vErr) return failDb(vErr, intent);
    return ok("assets.msg.updated", { intent });
  }
  if (intent === "value") {
    const parsed = parseForm(AssetValueSchema, form);
    if (!parsed.success) return invalid(parsed.errors, parsed.values, intent);
    const { error } = await supabase.rpc("record_asset_value", { p_asset: parsed.data.asset_id, p_value: parsed.data.value, p_date: parsed.data.valued_on });
    if (error) return failDb(error, intent);
    return ok("assets.msg.valued", { intent });
  }
  if (intent === "delete-valuation") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("asset_valuations").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("assets.msg.valuationRemoved", { intent });
  }
  if (intent === "delete") {
    const id = uuid.safeParse(form.get("id"));
    if (!id.success) return fail("errors.notFound");
    const { error } = await supabase.from("assets").delete().eq("id", id.data);
    if (error) return failDb(error, intent);
    return ok("assets.msg.deleted", { intent });
  }
  throw data("errors.unknownAction", { status: 400 });
}

function AssetDialog({ open, onClose, asset }: { open: boolean; onClose: () => void; asset?: AssetRow | null }) {
  const t = useT();
  const { profile } = useAppData();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  const editing = !!asset;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={editing ? t("assets.editTitle") : t("assets.add")}
      description={t("assets.formText")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="asset-form" loading={fetcher.state !== "idle"}>
            {editing ? t("common.saveChanges") : t("assets.add")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="asset-form" method="post" className="grid gap-4 sm:grid-cols-2" noValidate>
        <input type="hidden" name="intent" value={editing ? "update" : "create"} />
        {editing && <input type="hidden" name="id" value={asset.id} />}
        <Field label={t("common.name")} error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} name="name" defaultValue={asset?.name} placeholder="e.g. Apartment, Car, ETF portfolio" autoFocus />}
        </Field>
        <Field label={t("common.type")} error={errors.asset_type}>
          {(p) => (
            <Select {...p} name="asset_type" defaultValue={asset?.asset_type ?? "property"}>
              {ASSET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`assetTypes.${type}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("common.currency")} error={errors.currency}>
          {(p) => (
            <Select {...p} name="currency" defaultValue={asset?.currency ?? profile.currency}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("assets.currentValue")} error={errors.current_value} className="sm:col-span-2">
          {(p) => <Input {...p} name="current_value" inputMode="decimal" className="tabular" defaultValue={asset ? toMoneyString(asset.current_value) : ""} />}
        </Field>
        <Field label={t("common.description")} error={errors.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} name="description" rows={2} defaultValue={asset?.description ?? ""} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

function ValueDialog({ asset, onClose }: { asset: AssetRow | null; onClose: () => void }) {
  const t = useT();
  const fetcher = useFetcher();
  useFetcherToast(fetcher, () => onClose());
  const errors = fieldErrors(fetcher.data);
  if (!asset) return null;
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t("assets.updateValueTitle", { name: asset.name })}
      description={t("assets.updateValueText")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="value-form" loading={fetcher.state !== "idle"}>
            {t("assets.saveValue")}
          </Button>
        </>
      }
    >
      <fetcher.Form id="value-form" method="post" className="grid gap-4" noValidate>
        <input type="hidden" name="intent" value="value" />
        <input type="hidden" name="asset_id" value={asset.id} />
        <Field label={t("assets.valueIn", { currency: asset.currency })} error={errors.value}>
          {(p) => <Input {...p} name="value" inputMode="decimal" className="tabular" defaultValue={toMoneyString(asset.current_value)} autoFocus />}
        </Field>
        <Field label={t("assets.valuationDate")} error={errors.valued_on}>
          {(p) => <Input {...p} type="date" name="valued_on" defaultValue={today()} max={today()} />}
        </Field>
      </fetcher.Form>
    </Dialog>
  );
}

export default function Assets({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { assets, liabilities, base, valuations, assetId } = loaderData;
  const { accounts } = useAppData();
  const { money, date } = useFormat();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AssetRow | null>(null);
  const [valuing, setValuing] = useState<AssetRow | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const baseAssets = assets.filter((a) => a.currency === base);
  const totalAssets = sum(baseAssets.map((a) => a.current_value));
  const accountsPositive = sum(accounts.filter((a) => a.currency === base && dec(a.balance).gt(0)).map((a) => a.balance));
  const accountsNegative = sum(accounts.filter((a) => a.currency === base && dec(a.balance).lt(0)).map((a) => dec(a.balance).abs()));
  const totalLiabilities = dec(liabilities).plus(accountsNegative);
  const historyAsset = assets.find((a) => a.id === assetId);
  const groups = ASSET_TYPES.map((t) => ({ type: t, items: assets.filter((a) => a.asset_type === t) })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader
        title={t("nav.assets")}
        description={t("assets.description")}
        actions={
          <>
            <Link to="/net-worth" className={buttonClass("outline")}>
              <LineIcon /> {t("nav.netWorth")}
            </Link>
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t("assets.add")}
            </Button>
          </>
        }
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("assets.tracked")} value={money(totalAssets)} footer={<span>{t("assets.inAccounts", { amount: money(accountsPositive) })}</span>} />
        <StatCard label={t("netWorth.totalLiabilities")} value={money(totalLiabilities)} footer={<span>{t("assets.liabilitiesHint")}</span>} />
        <StatCard label={t("nav.netWorth")} value={money(totalAssets.plus(accountsPositive).minus(totalLiabilities))} footer={<span>{t("netWorth.formula")}</span>} />
      </div>
      {assets.length === 0 ? (
        <Card>
          <EmptyState
            icon={Gem}
            title={t("assets.empty")}
            description={t("assets.emptyText")}
            action={
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("assets.add")}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => {
            const Meta = TYPE_META[g.type];
            return (
              <section key={g.type}>
                <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                  <Meta.icon className="size-4" aria-hidden /> {t(`assetTypes.${g.type}`)}
                </h2>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {g.items.map((a) => (
                    <div key={a.id} className="card-surface flex flex-col gap-3 p-5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{a.name}</p>
                          {a.description && <p className="truncate text-xs text-muted-foreground">{a.description}</p>}
                        </div>
                        <Dropdown
                          label={`${a.name} actions`}
                          trigger={(p) => (
                            <Button variant="ghost" size="icon-sm" aria-label={`${a.name} actions`} {...p}>
                              <MoreHorizontal />
                            </Button>
                          )}
                        >
                          {(close) => (
                            <>
                              <DropdownItem icon={<TrendingUp />} onSelect={() => (close(), setValuing(a))}>
                                {t("assets.updateValue")}
                              </DropdownItem>
                              <DropdownItem icon={<History />} onSelect={() => (close(), navigate(`?asset=${a.id}`, { preventScrollReset: true }))}>
                                {t("assets.valueHistory")}
                              </DropdownItem>
                              <DropdownItem icon={<Pencil />} onSelect={() => (close(), setEditing(a))}>
                                {t("common.edit")}
                              </DropdownItem>
                              <DropdownSeparator />
                              <DropdownItem danger icon={<Trash2 />} onSelect={() => (close(), setDeleting(a.id))}>
                                {t("common.delete")}
                              </DropdownItem>
                            </>
                          )}
                        </Dropdown>
                      </div>
                      <p className="tabular text-xl font-semibold tracking-tight">{money(a.current_value, a.currency)}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Badge>{a.currency}</Badge>
                        Updated {date(a.updated_at.slice(0, 10))}
                        {a.currency !== base && <Badge tone="warning">Not in {base} totals</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <AssetDialog key={`new-${creating}`} open={creating} onClose={() => setCreating(false)} />
      <AssetDialog key={editing?.id ?? "edit"} open={!!editing} onClose={() => setEditing(null)} asset={editing} />
      <ValueDialog key={valuing?.id ?? "none"} asset={valuing} onClose={() => setValuing(null)} />
      <ConfirmAction
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("assets.deleteTitle")}
        description={t("assets.deleteText")}
        fields={{ intent: "delete", id: deleting ?? "" }}
      />
      <Dialog
        open={!!historyAsset && !!valuations}
        onClose={() => {
          const n = new URLSearchParams(params);
          n.delete("asset");
          navigate(`?${n}`, { replace: true, preventScrollReset: true });
        }}
        title={t("assets.historyTitle", { name: historyAsset?.name ?? "" })}
        size="lg"
      >
        {valuations && valuations.length > 0 ? (
          <>
            <LinesChart
              area
              data={valuations.map((v) => ({ date: v.valued_on, value: toChartNumber(v.value) }))}
              xKey="date"
              series={[{ key: "value", name: t("assets.value") }]}
              format={(v) => money(v, historyAsset?.currency)}
              compactFormat={(v) => money(v, historyAsset?.currency, { compact: true })}
              labelFormat={(d) => date(d)}
              height={220}
            />
            <ul className="mt-4 divide-y divide-border">
              {[...valuations].reverse().map((v) => (
                <li key={v.id} className="flex items-center justify-between py-2 text-[13px]">
                  <span>{date(v.valued_on)}</span>
                  <span className="flex items-center gap-2">
                    <span className="tabular font-medium">{money(v.value, historyAsset?.currency)}</span>
                    {valuations.length > 1 && (
                      <ConfirmAction
                        title={t("assets.removeTitle")}
                        description={t("assets.removeText")}
                        confirmLabel={t("common.remove")}
                        fields={{ intent: "delete-valuation", id: v.id }}
                        trigger={(open) => (
                          <Button size="icon-sm" variant="ghost" aria-label={t("assets.removeTitle")} onClick={open}>
                            <Trash2 />
                          </Button>
                        )}
                      />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("assets.noValuations")}</p>
        )}
      </Dialog>
    </>
  );
}
