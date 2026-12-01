import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RowsSkeleton } from "@/components/Loading";
import { Chip, TONE } from "@/components/StatusKit";
import type { Dashboard } from "@/lib/api";

const TH = "py-1.5 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--sd-quiet)]";
const TD = "py-1.5 pr-3";
const num = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString();
const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));
const date = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });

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
      <Panel title="Fertiliser by month" hint="Kg planned across the season's approved programmes." className="lg:col-span-2">
        {data.monthly.length === 0 ? <Empty>No approved programme for this season yet.</Empty> : (
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="var(--sd-line)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
                <YAxis width={44} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
                <Tooltip cursor={{ fill: "var(--sd-bg-soft)" }}
                  content={({ active, payload }) => {
                    const p = active ? (payload?.[0]?.payload as Dashboard["monthly"][number] | undefined) : undefined;
                    if (!p) return null;
                    return (
                      <div className="rounded-lg bg-foreground px-3 py-2 text-[12px] text-background shadow-[var(--sd-shadow-3)]">
                        <div className="font-semibold">{p.month}</div>
                        <div>{num(p.qty)} kg</div>
                        {p.cost > 0 && <div>Cost {num(p.cost)}</div>}
                      </div>
                    );
                  }} />
                <Bar dataKey="qty" name="Kg" fill="var(--sd-data-green)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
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

      <Panel title="Fertiliser store" hint="Stock on hand of the products the calendars schedule.">
        {data.stock.length === 0 ? <Empty>No calendar schedules a product yet.</Empty> : (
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
    </div>
  );
}
