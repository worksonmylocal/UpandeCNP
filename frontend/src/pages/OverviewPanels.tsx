import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RowsSkeleton } from "@/components/Loading";
import { Chip, TONE } from "@/components/StatusKit";
import type { Dashboard } from "@/lib/api";
import { openRecord } from "@/lib/open-record";

const TH = "py-1.5 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--sd-quiet)]";
const TD = "py-1.5 pr-3";
const num = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString();
const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));
const date = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—");
const ROW = "cursor-pointer border-t border-[var(--sd-line)] hover:bg-[var(--sd-bg-soft)]";
const ha = (n: number | null | undefined) => (Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });

/** A figure in a strip of figures. */
function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">{label}</div>
      <div className="text-[18px] font-semibold tabular-nums text-[var(--sd-ink)]">{value}</div>
      {hint && <div className="truncate text-[11.5px] text-[var(--sd-muted)]">{hint}</div>}
    </div>
  );
}

function Panel({ title, hint, children, className }: { title: string; hint: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{hint}</CardDescription></CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] text-[var(--sd-muted)]">{children}</p>;

/** One measure as a row of bars in plain HTML: the label, the bar, the figure (the figure is always written). */
function BarList({ rows, unit, color }: { rows: { label: string; value: number }[]; unit: string; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="grid gap-1.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-[12.5px]" title={`${r.label}: ${num(r.value)} ${unit}`}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-r-[4px]" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: color }} />
          <span className="tabular-nums text-[var(--sd-muted)]">{num(r.value)} {unit}</span>
        </li>
      ))}
    </ul>
  );
}

const PLANNED = "var(--sd-series-5)";
const APPLIED = "var(--sd-data-green)";

/** Planned against applied, month by month: a table of the two hides where the season fell behind; side-by-side bars show it. */
function MonthlyPlanApplied({ rows, cost }: { rows: Dashboard["plan_vs_applied"]; cost: Dashboard["monthly"] }) {
  const [asTable, setAsTable] = useState(false);
  if (rows.length === 0) return <Empty>No approved programme for this season yet.</Empty>;
  const costOf = new Map(cost.map((c) => [c.month, c.cost]));
  const pct = (r: { planned: number; applied: number }) => (r.planned ? Math.round((r.applied / r.planned) * 100) : null);
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-3 text-[11.5px] text-[var(--sd-muted)]">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: PLANNED }} />Planned</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: APPLIED }} />Applied</li>
        </ul>
        <button type="button" aria-pressed={asTable} onClick={() => setAsTable((t) => !t)}
          className="text-[12px] font-medium text-[var(--sd-muted)] underline-offset-2 hover:text-[var(--sd-ink)] hover:underline">
          {asTable ? "Show as chart" : "Show as table"}
        </button>
      </div>
      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[24rem] text-[12.5px]">
            <thead><tr><th className={TH}>Month</th><th className={`${TH} text-right`}>Planned</th><th className={`${TH} text-right`}>Applied</th><th className={`${TH} text-right`}>Applied %</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.month} className="border-t border-[var(--sd-line)]">
                <td className={`${TD} font-medium`}>{r.month}</td><td className={`${TD} text-right tabular-nums`}>{num(r.planned)} kg</td>
                <td className={`${TD} text-right tabular-nums`}>{num(r.applied)} kg</td><td className={`${TD} text-right tabular-nums`}>{pct(r) ?? "—"}{pct(r) != null ? "%" : ""}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="h-[240px] w-full" role="img"
          aria-label={`Kg planned and applied by month: ${rows.map((r) => `${r.month} ${num(r.applied)} of ${num(r.planned)}`).join(", ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%" barGap={2}>
              <CartesianGrid vertical={false} stroke="var(--sd-line)" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} interval={0} />
              <YAxis width={44} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
              <Tooltip cursor={{ fill: "var(--sd-bg-soft)" }}
                content={({ active, payload }) => {
                  const p = active ? (payload?.[0]?.payload as Dashboard["plan_vs_applied"][number] | undefined) : undefined;
                  if (!p) return null;
                  const c = costOf.get(p.month);
                  return (
                    <div className="rounded-lg bg-foreground px-3 py-2 text-[12px] text-background shadow-[var(--sd-shadow-3)]">
                      <div className="font-semibold">{p.month}</div>
                      <div>Planned {num(p.planned)} kg</div>
                      <div>Applied {num(p.applied)} kg{pct(p) != null ? ` (${pct(p)}%)` : ""}</div>
                      {c ? <div>Planned cost {num(c)}</div> : null}
                    </div>
                  );
                }} />
              <Bar dataKey="planned" name="Planned" fill={PLANNED} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              <Bar dataKey="applied" name="Applied" fill={APPLIED} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}

const STATUS = [
  { key: "Completed", color: "var(--sd-data-green)" },
  { key: "In Progress", color: "var(--sd-data-cyan)" },
  { key: "Pending", color: "var(--sd-line)" },
  { key: "Behind Schedule", color: "var(--sd-data-red)" },
] as const;

/** The dashboard below the headline figures: everything recorded and everything coming from production. */
export function OverviewPanels({ data, loading }: { data: Dashboard | null; loading: boolean }) {
  if (!data) return loading ? <Card className="mt-4"><CardContent className="pt-4"><RowsSkeleton rows={6} /></CardContent></Card> : null;
  const att = data.attendance;
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      {data.production && (
        <Panel title="From production" hint="The blocks of the sections using crop nutrition, as production keeps them today." className="lg:col-span-2">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Stat label="Blocks" value={num(data.production.blocks)} hint={`${num(data.production.in_cycle)} with a crop cycle running`} />
            <Stat label="Area" value={`${ha(data.production.area_ha)} ha`} />
            <Stat label="Plants" value={num(data.production.plants)} />
            <Stat label="Labour" value={`${num(data.production.labour_person_days)} days`} hint={`casual labour, last ${data.production.labour_days} days`} />
            <Stat label="Varieties" value={num(data.production.varieties.length)} hint={data.production.varieties.slice(0, 3).map((v) => `${v.variety} ${v.blocks}`).join(" · ")} />
          </div>
          {data.production.stages.length > 0 && (
            <div className="mt-4">
              <div className="mb-1.5 text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">Crop stage today</div>
              <BarList rows={data.production.stages.map((r) => ({ label: r.stage, value: r.blocks }))} unit="blocks" color="var(--sd-data-cyan)" />
            </div>
          )}
        </Panel>
      )}

      <Panel title="Planned and applied by month" hint="Kg in the block plans of the season's approved programmes, and what the field applied against each month's plans, in season order." className="lg:col-span-2">
        <MonthlyPlanApplied rows={data.plan_vs_applied ?? []} cost={data.monthly} />
      </Panel>

      <Panel title="Progress by section" hint="Blocks done, under way, waiting, and behind their month.">
        {data.progress.length === 0 ? <Empty>No block plans in the field yet.</Empty> : (
          <>
            <ul className="mb-3 flex flex-wrap gap-3 text-[11.5px] text-[var(--sd-muted)]">
              {STATUS.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.key}</li>)}
            </ul>
            <ul className="grid gap-2.5">
              {data.progress.map((p) => (
                <li key={p.section} className="text-[12.5px]">
                  <div className="mb-1 flex justify-between"><span className="font-medium">{p.section}</span><span className="tabular-nums text-[var(--sd-muted)]">{p.counts.Completed} of {p.total_blocks} blocks · {Math.round(p.pct_complete)}%</span></div>
                  <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-[4px]">
                    {STATUS.map((s) => p.counts[s.key] > 0 && (
                      <span key={s.key} title={`${s.key}: ${p.counts[s.key]}`} style={{ flexGrow: p.counts[s.key], background: s.color }} />
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      <Panel title="By product" hint="Kg each product accounts for this season.">
        {data.products.length === 0 ? <Empty>Nothing planned yet.</Empty> : (
          <BarList rows={data.products.slice(0, 10).map((r) => ({ label: r.product_name || r.product, value: r.qty }))} unit="kg" color="var(--sd-data-indigo)" />
        )}
      </Panel>

      <Panel title="Fertiliser store" hint="Stock on hand of the products the programmes use.">
        {data.stock.length === 0 ? <Empty>No approved programme uses a product yet.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Product</th><th className={`${TH} text-right`}>In store</th></tr></thead>
            <tbody>{data.stock.map((s) => (
              <tr key={s.item_code} className="border-t border-[var(--sd-line)]">
                <td className={TD}>{s.product}</td>
                <td className={`${TD} text-right tabular-nums ${s.qty <= 0 ? "font-medium text-[var(--sd-data-red)]" : ""}`}>{num(s.qty)} kg</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Leaf deficiencies" hint="Blocks whose latest leaf analysis reads deficient, by nutrient.">
        {data.leaf.length === 0 ? <Empty>No deficiencies in this season's leaf analyses.</Empty> : (
          <BarList rows={data.leaf.map((r) => ({ label: r.nutrient, value: r.count }))} unit="blocks" color="var(--sd-data-amber)" />
        )}
      </Panel>

      <Panel title="Variance alerts" hint="Applications off their plan by more than the threshold in Settings.">
        {data.variance.length === 0 ? <Empty>Every application is within the threshold.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Block</th><th className={TH}>Product</th><th className={`${TH} text-right`}>Planned</th><th className={`${TH} text-right`}>Applied</th><th className={`${TH} text-right`}>Off by</th></tr></thead>
            <tbody>{data.variance.map((v) => (
              <tr key={v.name} className="border-t border-[var(--sd-line)]">
                <td className={`${TD} font-medium`}>{v.block}</td><td className={TD}>{v.fertilizer_product_name || v.fertilizer_product}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(v.planned_quantity_kg)}</td><td className={`${TD} text-right tabular-nums`}>{num(v.actual_quantity_applied_kg)}</td>
                <td className={`${TD} text-right`}><Chip className={TONE.warn}>{v.variance_kg > 0 ? "+" : "−"}{Math.round(v.variance_pct)}%</Chip></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Latest applications" hint={att ? `Recorded from the field. Today's attendance: ${Object.entries(att).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ") || "none marked yet"}.` : "Recorded from the field."}>
        {data.recent.length === 0 ? <Empty>No application recorded yet.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Date</th><th className={TH}>Block</th><th className={TH}>Product</th><th className={`${TH} text-right`}>Applied</th></tr></thead>
            <tbody>{data.recent.map((r, i) => (
              <tr key={i} className="border-t border-[var(--sd-line)]">
                <td className={TD}>{date(r.application_date)}</td><td className={`${TD} font-medium`}>{r.block}</td>
                <td className={TD}>{r.fertilizer_product_name || r.fertilizer_product}{r.applied_in_full ? "" : " · part"}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(r.actual_quantity_applied_kg)} kg</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Applied by week" hint="Kg recorded from the field, the last twelve weeks.">
        {data.weekly.every((w) => !w.kg) ? <Empty>Nothing applied in the last twelve weeks.</Empty> : (
          <div className="h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.weekly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="25%">
                <CartesianGrid vertical={false} stroke="var(--sd-line)" />
                <XAxis dataKey="week" tickFormatter={(w: string) => date(w)} tickLine={false} axisLine={false} tick={{ fontSize: 10.5, fill: "var(--sd-quiet)" }} />
                <YAxis width={44} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
                <Tooltip cursor={{ fill: "var(--sd-bg-soft)" }}
                  content={({ active, payload }) => {
                    const p = active ? (payload?.[0]?.payload as Dashboard["weekly"][number] | undefined) : undefined;
                    return p ? <div className="rounded-lg bg-foreground px-3 py-2 text-[12px] text-background shadow-[var(--sd-shadow-3)]">Week of {date(p.week)}: {num(p.kg)} kg</div> : null;
                  }} />
                <Bar dataKey="kg" fill="var(--sd-data-green)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <Panel title="Programmes" hint="This season's programmes by where they stand.">
        {!data.programmes || Object.keys(data.programmes).length === 0 ? <Empty>No programme for this season yet.</Empty> : (
          <BarList rows={Object.entries(data.programmes).map(([k, n]) => ({ label: k, value: n }))} unit="" color="var(--sd-data-green)" />
        )}
      </Panel>

      <Panel title="Store requests" hint={data.store ? `Fertiliser asked of the store: ${data.store.waiting} waiting, ${data.store.issued} issued of ${data.store.total}.` : "Fertiliser asked of the store."}>
        {!data.store || data.store.latest.length === 0 ? <Empty>No fertiliser asked of the store yet.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Date</th><th className={TH}>Block</th><th className={TH}>Product</th><th className={`${TH} text-right`}>Kg</th><th className={TH}>Status</th></tr></thead>
            <tbody>{data.store.latest.map((r) => (
              <tr key={r.name} className={ROW} onClick={() => window.open(`/app/material-request/${encodeURIComponent(r.name)}`, "_blank", "noopener")}>
                <td className={TD}>{date(r.transaction_date)}</td><td className={`${TD} font-medium`}>{r.block ?? "—"}</td>
                <td className={TD}>{r.fertilizer_product_name ?? "—"}</td><td className={`${TD} text-right tabular-nums`}>{num(r.qty)}</td>
                <td className={TD}><Chip className={TONE.quiet}>{r.state ?? "—"}</Chip></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Corrections waiting" hint={data.corrections && Object.keys(data.corrections.counts).length ? Object.entries(data.corrections.counts).map(([k, n]) => `${n} ${k.toLowerCase()}`).join(", ") : "Changes asked to a recorded application or store request."}>
        {!data.corrections || data.corrections.pending.length === 0 ? <Empty>No correction waiting for a decision.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Asked</th><th className={TH}>Block</th><th className={TH}>Type</th><th className={`${TH} text-right`}>Was</th><th className={`${TH} text-right`}>Now</th></tr></thead>
            <tbody>{data.corrections.pending.map((r) => (
              <tr key={r.name} className={ROW} onClick={() => openRecord("Correction Request", r.name)}>
                <td className={TD}>{date(r.requested_on)}</td><td className={`${TD} font-medium`}>{r.block ?? "—"}</td><td className={TD}>{r.request_type}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(r.original_quantity)}</td><td className={`${TD} text-right tabular-nums`}>{num(r.corrected_quantity)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Budgets" hint="Each programme's fertiliser budget against what was spent.">
        {data.budgets.length === 0 ? <Empty>No budget for this season yet.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Programme</th><th className={`${TH} text-right`}>Budget</th><th className={`${TH} text-right`}>Actual</th><th className={`${TH} text-right`}>Per ha</th></tr></thead>
            <tbody>{data.budgets.map((b) => (
              <tr key={b.name} className={ROW} onClick={() => openRecord("Fertilizer Budget", b.name)}>
                <td className={`${TD} font-medium`}>{b.fertilizer_programme ?? b.name}</td><td className={`${TD} text-right tabular-nums`}>{num(b.total_budget_ksh)}</td>
                <td className={`${TD} text-right tabular-nums ${b.total_actual > b.total_budget_ksh ? "text-[var(--sd-data-red)]" : ""}`}>{num(b.total_actual)}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(b.cost_per_ha_actual)} / {num(b.cost_per_ha_budget)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Latest leaf analyses" hint="Sampled blocks, with the variety and stage production has for them.">
        {data.leaf_recent.length === 0 ? <Empty>No leaf analysis for this season yet.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Sampled</th><th className={TH}>Block</th><th className={TH}>Variety</th><th className={TH}>Stage</th><th className={TH}>Laboratory</th></tr></thead>
            <tbody>{data.leaf_recent.map((r) => (
              <tr key={r.name} className={ROW} onClick={() => openRecord("Leaf Analysis", r.name)}>
                <td className={TD}>{date(r.sampling_date)}</td><td className={`${TD} font-medium`}>{r.block ?? "—"}</td>
                <td className={TD}>{r.ctx_variety ?? "—"}</td><td className={TD}>{r.ctx_stage ?? "—"}</td><td className={TD}>{r.laboratory ?? "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>

      <Panel title="Fertigation" hint="Active fertigation programmes, and how much of production grows under each.">
        {data.fertigation.length === 0 ? <Empty>No active fertigation programme.</Empty> : (
          <table className="w-full text-[12.5px]">
            <thead><tr><th className={TH}>Programme</th><th className={TH}>Section</th><th className={TH}>Variety</th><th className={`${TH} text-right`}>Blocks</th><th className={`${TH} text-right`}>Ha</th></tr></thead>
            <tbody>{data.fertigation.map((r) => (
              <tr key={r.name} className={ROW} onClick={() => openRecord("Fertigation Programme", r.name)}>
                <td className={`${TD} font-medium`}>{r.title ?? r.name}</td><td className={TD}>{r.section ?? "—"}</td><td className={TD}>{r.variety ?? "all"}</td>
                <td className={`${TD} text-right tabular-nums`}>{num(r.ctx_blocks)}</td><td className={`${TD} text-right tabular-nums`}>{ha(r.ctx_area_ha)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
