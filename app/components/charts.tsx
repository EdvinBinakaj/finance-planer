import { useEffect, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Skeleton } from "./ui/skeleton";

/**
 * Chart primitives. Colors come from theme variables (--chart-1..6),
 * so presets / chart-palette preferences restyle every chart at once.
 * Series colors follow the entity (fixed slot), never rank.
 */
export const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];

const axisProps = {
  stroke: "var(--muted-foreground)",
  tick: { fill: "var(--muted-foreground)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
} as const;

/** Recharts measures the DOM; render a same-size skeleton during SSR. */
function ClientOnly({ height, children }: { height: number; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return <div style={{ height }}>{mounted ? children : <Skeleton className="h-full w-full rounded-lg" />}</div>;
}

type Fmt = (v: number) => string;

function ChartTooltip({ active, payload, label, format, labelFormat }: { active?: boolean; payload?: Array<{ name?: string; value?: number; color?: string; dataKey?: string }>; label?: string; format: Fmt; labelFormat?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-36 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      {label != null && <p className="mb-1.5 font-medium text-foreground">{labelFormat ? labelFormat(String(label)) : label}</p>}
      <ul className="space-y-1">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-full" style={{ background: p.color }} />
              {p.name}
            </span>
            <span className="tabular font-medium text-foreground">{format(Number(p.value ?? 0))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LegendRow({ items }: { items: { name: string; color: string; dashed?: boolean }[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm" style={{ background: i.dashed ? `repeating-linear-gradient(90deg, ${i.color} 0 3px, transparent 3px 5px)` : i.color }} />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

export type Series = { key: string; name: string; color?: string; dashed?: boolean };

export function BarsChart({
  data,
  xKey,
  series,
  format,
  compactFormat,
  labelFormat,
  height = 260,
  stacked,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: Series[];
  format: Fmt;
  compactFormat?: Fmt;
  labelFormat?: (l: string) => string;
  height?: number;
  stacked?: boolean;
}) {
  return (
    <>
      <LegendRow items={series.map((s, i) => ({ name: s.name, color: s.color ?? SERIES[i] }))} />
      <ClientOnly height={height}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey={xKey} {...axisProps} tickFormatter={labelFormat} minTickGap={12} />
            <YAxis {...axisProps} width={56} tickFormatter={compactFormat ?? format} />
            <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} content={<ChartTooltip format={format} labelFormat={labelFormat} />} />
            <ReferenceLine y={0} stroke="var(--border)" />
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.name}
                fill={s.color ?? SERIES[i]}
                stackId={stacked ? "a" : undefined}
                radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : 0) : [4, 4, 0, 0]}
                maxBarSize={28}
                stroke="var(--card)"
                strokeWidth={stacked ? 1 : 0}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </ClientOnly>
    </>
  );
}

export function LinesChart({
  data,
  xKey,
  series,
  format,
  compactFormat,
  labelFormat,
  height = 260,
  area,
}: {
  data: Record<string, unknown>[];
  xKey: string;
  series: Series[];
  format: Fmt;
  compactFormat?: Fmt;
  labelFormat?: (l: string) => string;
  height?: number;
  area?: boolean;
}) {
  const common = (
    <>
      <CartesianGrid vertical={false} stroke="var(--border)" />
      <XAxis dataKey={xKey} {...axisProps} tickFormatter={labelFormat} minTickGap={16} />
      <YAxis {...axisProps} width={56} tickFormatter={compactFormat ?? format} domain={["auto", "auto"]} />
      <Tooltip cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }} content={<ChartTooltip format={format} labelFormat={labelFormat} />} />
    </>
  );
  return (
    <>
      <LegendRow items={series.map((s, i) => ({ name: s.name, color: s.color ?? SERIES[i], dashed: s.dashed }))} />
      <ClientOnly height={height}>
        <ResponsiveContainer width="100%" height="100%">
          {area ? (
            <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
              <defs>
                {series.map((s, i) => (
                  <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color ?? SERIES[i]} stopOpacity={0.22} />
                    <stop offset="100%" stopColor={s.color ?? SERIES[i]} stopOpacity={0} />
                  </linearGradient>
                ))}
              </defs>
              {common}
              {series.map((s, i) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color ?? SERIES[i]}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? "5 4" : undefined}
                  fill={`url(#grad-${s.key})`}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                  dot={false}
                />
              ))}
            </AreaChart>
          ) : (
            <LineChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
              {common}
              {series.map((s, i) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color ?? SERIES[i]}
                  strokeWidth={2}
                  strokeDasharray={s.dashed ? "5 4" : undefined}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </ClientOnly>
    </>
  );
}

/** Donut + value list (the list doubles as legend and table view). */
export function DonutChart({
  data,
  format,
  height = 200,
  centerLabel,
  centerValue,
}: {
  data: { name: string; value: number; color?: string }[];
  format: Fmt;
  height?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,200px)_1fr]">
      <div className="relative">
        <ClientOnly height={height}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="96%" paddingAngle={1.5} stroke="var(--card)" strokeWidth={2} isAnimationActive>
                {data.map((d, i) => (
                  <Cell key={d.name} fill={d.color ?? SERIES[i % SERIES.length]} />
                ))}
              </Pie>
              <Tooltip content={<ChartTooltip format={format} />} />
            </PieChart>
          </ResponsiveContainer>
        </ClientOnly>
        {centerValue && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] text-muted-foreground">{centerLabel}</span>
            <span className="tabular text-sm font-semibold">{centerValue}</span>
          </div>
        )}
      </div>
      <ul className="space-y-2 text-[13px]">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.color ?? SERIES[i % SERIES.length] }} />
            <span className="min-w-0 flex-1 truncate text-foreground/90">{d.name}</span>
            <span className="tabular text-muted-foreground">{total ? Math.round((d.value / total) * 100) : 0}%</span>
            <span className="tabular w-24 text-right font-medium">{format(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export { Legend };
