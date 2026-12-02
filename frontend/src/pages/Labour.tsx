import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Send } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { KpiCard, KpiGrid } from "@/components/KpiCard";
import { FilterSelect } from "@/components/FilterSelect";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { Chip, TONE } from "@/components/StatusKit";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getLabour, isError, sendLabour, type Boot, type Labour as Data, type LabourFigures } from "@/lib/api";
import { qty, shortDate, trimQty } from "@/lib/format";
import { openRecord } from "@/lib/open-record";
import { routeHash } from "@/lib/router";

const TH = "py-1.5 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--sd-quiet)]";
const THR = `${TH} text-right`;
const TD = "py-1.5 pr-3";
const TDR = `${TD} text-right tabular-nums`;
const days = (n: number | null | undefined) => trimQty(Math.round((Number(n) || 0) * 100) / 100);
const money = (n: number | null | undefined) => qty(n, 0);

/** "2026-W49" -> "Week 49, 2026"; "2026-12" -> "Dec 2026". */
export function periodLabel(p: string): string {
  const w = /^(\d{4})-W(\d{2})$/.exec(p);
  if (w) return `Week ${Number(w[2])}, ${w[1]}`;
  const m = /^(\d{4})-(\d{2})$/.exec(p);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  return p;
}

function stateTone(state: string | null): string {
  if (!state) return TONE.quiet;
  const s = state.toLowerCase();
  if (/(reject|cancel|delet)/.test(s)) return TONE.bad;
  if (/(approv|paid|complete|done|confirm)/.test(s)) return TONE.ok;
  return TONE.warn;
}

/** Man-days needed week by week (and, with Work Management, done): the weeks in a row show the load's shape the
 *  table lists one figure at a time. Weeks only; a month's applications would dwarf a week's bar. */
function WeeklyChart({ rows, wm }: { rows: (LabourFigures & { period: string })[]; wm: boolean }) {
  const weeks = rows.filter((r) => /^\d{4}-W\d{2}$/.test(r.period)).sort((a, b) => a.period.localeCompare(b.period))
    .map((r) => ({ ...r, label: `W${Number(r.period.slice(6))}`, needed: Math.round(r.man_days * 10) / 10, done: Math.round(r.actual_person_days * 10) / 10 }));
  if (weeks.length < 2) return null;
  return (
    <div>
      {wm && (
        <ul className="mb-2 flex flex-wrap gap-3 text-[11.5px] text-[var(--sd-muted)]">
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--sd-series-5)]" />Needed</li>
          <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[var(--sd-data-green)]" />Done</li>
        </ul>
      )}
      <div className="h-[180px] w-full" role="img" aria-label={`Man-days needed by week: ${weeks.map((w) => `${periodLabel(w.period)} ${w.needed}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={weeks} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%" barGap={2}>
            <CartesianGrid vertical={false} stroke="var(--sd-line)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
            <YAxis width={36} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--sd-quiet)" }} />
            <Tooltip cursor={{ fill: "var(--sd-bg-soft)" }}
              content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as (typeof weeks)[number] | undefined) : undefined;
                return p ? (
                  <div className="rounded-lg bg-foreground px-3 py-2 text-[12px] text-background shadow-[var(--sd-shadow-3)]">
                    <div className="font-semibold">{periodLabel(p.period)}</div>
                    <div>Needed {days(p.man_days)} man-days</div>
                    {wm && <div>Done {days(p.actual_person_days)} person-days</div>}
                  </div>
                ) : null;
              }} />
            <Bar dataKey="needed" name="Needed" fill={wm ? "var(--sd-series-5)" : "var(--sd-data-green)"} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
            {wm && <Bar dataKey="done" name="Done" fill="var(--sd-data-green)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** The figures in a by-activity or by-week table: needed against what Work Management planned and recorded. */
function FiguresTable({ label, rows, wm }: { label: string; rows: (LabourFigures & { key: string })[]; wm: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-[12.5px]">
        <thead>
          <tr>
            <th className={TH}>{label}</th><th className={THR}>Needed</th>
            {wm && <><th className={THR}>Planned</th><th className={THR}>Done</th><th className={THR}>Cost recorded</th><th className={THR}>Paid</th></>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-[var(--sd-line)]">
              <td className={`${TD} font-medium`}>{r.key}</td><td className={TDR}>{days(r.man_days)}</td>
              {wm && (
                <>
                  <td className={TDR}>{days(r.planned_person_days)}</td><td className={TDR}>{days(r.actual_person_days)}</td>
                  <td className={TDR}>{money(r.actual_cost)}</td><td className={TDR}>{money(r.paid_cost)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NoNorms({ canManage }: { canManage: boolean }) {
  return (
    <Card>
      <CardContent className="pt-4 text-[13px] text-[var(--sd-muted)]">
        No labour norms yet, so no activity counts as labour. A norm says how many man-days an activity takes per hectare,
        tree, kg or application.{" "}
        {canManage ? <a className="underline" href={routeHash("settings")}>Add them under Settings &gt; Labour.</a> : "Ask a farm manager to add them under Settings."}
      </CardContent>
    </Card>
  );
}

/** The labour crop nutrition's plans need, week by week, and what Work Management planned, recorded, confirmed and paid for it. */
export function Labour({ boot, farm, onFarm }: { boot: Boot; farm: string | null; onFarm: (farm: string | null) => void }) {
  const toast = useToast();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const load = () => {
    setLoading(true);
    void getLabour(farm, from || null, to || null).then((r) => {
      setLoading(false);
      if (isError(r)) return setError(r.error);
      setError(null);
      setData(r);
    });
  };
  useEffect(load, [farm, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    setSending(true);
    const r = await sendLabour(farm, from || null, to || null);
    setSending(false);
    if (isError(r)) return toast.show(r.error, "error");
    setData(r);
    const res = r.result;
    toast.show(res ? (res.gated ? `${res.needs} needs synced. ${res.gated}.` : `${res.needs} needs synced, ${res.sent} in Work Management${res.notes.length ? `, ${res.notes.length} with a note` : ""}.`) : "Labour sent.", "ok");
  };

  const t = data?.totals;
  const wm = !!data?.wm_installed;
  return (
    <PageShell
      title="Labour"
      eyebrow={farm ?? "Crop Nutrition"}
      description={
        wm
          ? "The man-days the plans need (fertiliser applications by month, fertigation by week), and what Work Management planned, recorded, confirmed and paid for them."
          : "The man-days the plans need: fertiliser applications by month, fertigation by week, from the labour norms in Settings."
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {boot.farms.length > 1 && <FilterSelect label="Farm" value={farm ?? ""} onChange={(v) => onFarm(v || null)} options={boot.farms} allLabel="All farms" />}
          <Input type="date" aria-label="From" className="h-8 w-40" value={from || data?.window[0] || ""} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" aria-label="To" className="h-8 w-40" value={to || data?.window[1] || ""} onChange={(e) => setTo(e.target.value)} />
          <RefreshButton onClick={load} loading={loading} label="labour" />
          {boot.wm_installed && (
            <Button type="button" size="sm" disabled={sending || !data?.has_norms || !data?.wm_active} onClick={() => void send()}
              title={data && !data.wm_active ? data.rule.text : undefined}>
              <Send className="h-3.5 w-3.5" /> {sending ? "Sending…" : "Send labour to Work Management"}
            </Button>
          )}
        </div>
      }
    >
      {error && <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      {data && !data.has_norms && <NoNorms canManage={boot.can_manage} />}
      {data && wm && (
        <p className="text-[13px] text-[var(--sd-muted)]" data-testid="labour-rule">
          <span className="font-medium text-[var(--sd-ink)]">Rule in force:</span> {data.rule.text}{" "}
          {data.rule.monthly_rounds === "One week" ? `Monthly rounds: week ${data.rule.round_week} of the month.` : "Monthly rounds: the whole month."}{" "}
          Person-days: {data.rule.person_days.toLowerCase()}.
        </p>
      )}

      <KpiGrid cols={wm ? 5 : 2}>
        <KpiCard label="Needed" value={days(t?.man_days)} hint={data ? `man-days, ${shortDate(data.window[0])} to ${shortDate(data.window[1])}` : "man-days"} loading={loading && !data} />
        {wm ? (
          <>
            <KpiCard label="Planned" value={days(t?.planned_person_days)} hint={`person-days · cost ${money(t?.planned_cost)}`} loading={loading && !data} />
            <KpiCard label="Done" value={days(t?.actual_person_days)} hint={`person-days · cost recorded ${money(t?.actual_cost)}`} loading={loading && !data} tone="good" />
            <KpiCard label="Confirmed" value={money(t?.confirmed_cost)} hint="cost confirmed in Work Management" loading={loading && !data} />
            <KpiCard label="Paid" value={money(t?.paid_cost)} hint={`of ${money(t?.actual_cost)} recorded`} loading={loading && !data} />
          </>
        ) : (
          <KpiCard label="Needs" value={qty(data?.rows.length ?? 0)} hint="block-activity periods" loading={loading && !data} />
        )}
      </KpiGrid>

      {data && data.rows.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>By activity</CardTitle><CardDescription>Man-days and person-days.</CardDescription></CardHeader>
            <CardContent><FiguresTable label="Activity" wm={wm} rows={data.by_activity.map((r) => ({ ...r, key: r.activity }))} /></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>By week</CardTitle><CardDescription>Fertigation by week; fertiliser applications by the month they fall in.</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <WeeklyChart rows={data.by_period} wm={wm} />
              <FiguresTable label="Week / month" wm={wm} rows={data.by_period.map((r) => ({ ...r, key: periodLabel(r.period) }))} />
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Needs</CardTitle>
          <CardDescription>One row per block, activity and week (or month){wm ? ", with its Work Management plan" : ""}.</CardDescription>
        </CardHeader>
        <CardContent>
          {!data ? <RowsSkeleton rows={6} /> : data.rows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--sd-muted)]">
              {data.has_norms ? "No labour needed in this window." : "Nothing counted until a norm is set."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-[12.5px]">
                <thead>
                  <tr>
                    <th className={TH}>When</th><th className={TH}>Block</th><th className={TH}>Activity</th><th className={THR}>Quantity</th>
                    <th className={THR}>Man-days</th>
                    {wm && <><th className={TH}>Work Management plan</th><th className={TH}>State</th><th className={THR}>Planned</th><th className={THR}>Done</th><th className={THR}>Cost</th><th className={TH}>Note</th></>}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.name} className="cursor-pointer border-t border-[var(--sd-line)] align-top hover:bg-[var(--sd-bg-soft)]" onClick={() => openRecord("Crop Nutrition Labour Need", r.name)}>
                      <td className={TD}><div className="font-medium">{periodLabel(r.period)}</div><div className="text-[11.5px] text-[var(--sd-muted)]">{shortDate(r.from_date)} – {shortDate(r.to_date)}</div></td>
                      <td className={TD}><div className="font-medium">{r.block ?? "—"}</div>{r.section && <div className="text-[11.5px] text-[var(--sd-muted)]">{r.section}</div>}</td>
                      <td className={TD}>{r.activity}{r.method ? <span className="text-[var(--sd-muted)]"> · {r.method}</span> : null}</td>
                      <td className={TDR}>{trimQty(r.quantity)} <span className="text-[var(--sd-muted)]">{r.uom || r.basis || ""}</span></td>
                      <td className={TDR} title={r.man_days_exact !== r.man_days ? `${trimQty(r.man_days_exact)} by the norm` : undefined}>{days(r.man_days)}</td>
                      {wm && (
                        <>
                          <td className={TD}>
                            {r.wm_planner ? (
                              <a className="underline" href={`/app/work-management-planner/${encodeURIComponent(r.wm_planner)}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>{r.wm_planner}</a>
                            ) : <span className="text-[var(--sd-muted)]">not sent</span>}
                          </td>
                          <td className={TD}>{r.wm_state ? <Chip className={stateTone(r.wm_state)}>{r.wm_state}</Chip> : "—"}</td>
                          <td className={TDR}>{days(r.planned_person_days)}</td><td className={TDR}>{days(r.actual_person_days)}</td>
                          <td className={TDR}>{money(r.actual_cost)}{r.paid_cost ? <div className="text-[11.5px] text-[var(--sd-muted)]">paid {money(r.paid_cost)}</div> : null}</td>
                          <td className={`${TD} max-w-[18rem] text-[11.5px] text-[var(--sd-muted)]`}>{r.wm_note || ""}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}

/** The Overview's labour panel: the window's needed man-days against Work Management's figures, by activity. */
export function LabourPanel({ data, farm }: { data: Data | null; farm: string | null }) {
  const link = <a className="underline" href={routeHash("labour", farm)}>Open labour</a>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Labour</CardTitle>
        <CardDescription>
          {data ? `Man-days the plans need, ${shortDate(data.window[0])} to ${shortDate(data.window[1])}.` : "Man-days the plans need."} {link}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!data ? <RowsSkeleton rows={3} /> : !data.has_norms ? (
          <p className="text-[13px] text-[var(--sd-muted)]">No labour norms yet: set them under Settings &gt; Labour to count the plans' labour.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ["Needed", `${days(data.totals.man_days)} md`],
                ...(data.wm_installed
                  ? [["Planned", `${days(data.totals.planned_person_days)} d`], ["Done", `${days(data.totals.actual_person_days)} d`], ["Paid", money(data.totals.paid_cost)]]
                  : [["Needs", qty(data.rows.length)]]),
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">{label}</div>
                  <div className="text-[18px] font-semibold tabular-nums text-[var(--sd-ink)]">{value}</div>
                </div>
              ))}
            </div>
            {data.by_activity.length > 0 && (
              <ul className="mt-3 grid gap-1 text-[12.5px]">
                {data.by_activity.map((a) => (
                  <li key={a.activity} className="flex justify-between border-t border-[var(--sd-line)] pt-1">
                    <span>{a.activity}</span><span className="tabular-nums text-[var(--sd-muted)]">{days(a.man_days)} man-days</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
