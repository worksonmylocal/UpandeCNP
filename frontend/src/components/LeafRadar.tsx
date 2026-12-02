import { useEffect, useMemo, useState } from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { FilterSelect } from "@/components/FilterSelect";
import { ChartSkeleton } from "@/components/Loading";
import { LeafEmpty } from "@/components/LeafArt";
import { Chip, TONE } from "@/components/StatusKit";
import { Card, CardContent, CardDescription, CardHeaderRow, CardHeading, CardTitle, CardTools } from "@/components/ui/card";
import { isError, leafVsNorms, type LeafBlock, type LeafReading } from "@/lib/api";
import { RECORD_CHANGED, openRecord } from "@/lib/open-record";

/**
 * One block's leaf analysis on a spider chart, against the leaf norms.
 *
 * Nutrients are read in different units over very different ranges (nitrogen
 * in a few per cent, manganese in hundreds of ppm), so each spoke is scaled
 * to its OWN normal range: the low end of the range sits on the inner ring,
 * the high end on the outer, and the shaded band between them is "normal" on
 * every spoke at once. A reading inside the band is adequate, one that falls
 * toward the centre is deficient, one that pushes out past it is in excess.
 * The real figures are in the tooltip and in the table under the chart.
 */

export const INNER = 50; // where the low end of the range sits
export const OUTER = 100; // where the high end sits
const CAP = 150; // a reading far past the range stops at the rim

export function score(r: LeafReading): number | null {
  const { low, high, value } = r;
  if (low == null || high == null || high <= low) return null;
  if (value < low) return Math.max(0, (INNER * value) / low);
  if (value <= high) return INNER + ((OUTER - INNER) * (value - low)) / (high - low);
  return Math.min(CAP, OUTER + ((OUTER - INNER) * (value - high)) / (high - low));
}

export function readStatus(r: LeafReading): "Deficient" | "Adequate" | "Excess" | null {
  if (r.status === "Deficient" || r.status === "Adequate" || r.status === "Excess") return r.status;
  if (r.low == null || r.high == null) return null;
  return r.value < r.low ? "Deficient" : r.value > r.high ? "Excess" : "Adequate";
}

const STATUS_TONE = { Deficient: TONE.bad, Adequate: TONE.ok, Excess: TONE.warn } as const;
export const STATUS_DOT = { Deficient: "var(--sd-data-red)", Adequate: "var(--sd-ink)", Excess: "var(--sd-sev-high)" } as const;
export const BAND = "var(--sd-sev-moderate)";
const fig = (n: number | null | undefined) => (n == null ? "—" : Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 }));
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export interface Point { nutrient: string; score: number; low: number; high: number; r: LeafReading; status: ReturnType<typeof readStatus> }

/**
 * The spider chart itself: the normal band (inner ring to outer ring on every spoke) and one line of
 * readings, each point coloured by its status. Used by the Leaf Analysis page for one block and by the
 * Overview's leaf health card for the farm's average.
 */
export function NormsRadar({ points, name, height, label, tip, compact }: {
  points: Point[]; name: string; height: number; label: string; tip: (p: Point) => React.ReactNode; compact?: boolean;
}) {
  return (
    <div className="mx-auto w-full max-w-[460px]" style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={points} outerRadius={compact ? "74%" : "72%"} margin={compact ? { top: 4, right: 8, bottom: 4, left: 8 } : { top: 8, right: 16, bottom: 8, left: 16 }}>
          <PolarGrid stroke="var(--sd-line)" />
          <PolarRadiusAxis domain={[0, CAP]} tick={false} axisLine={false} />
          <PolarAngleAxis dataKey="nutrient" tick={{ fontSize: compact ? 11 : 12, fill: "var(--sd-muted)", fontWeight: 500 }} />
          <Radar name="Normal range" dataKey="high" stroke={BAND} strokeDasharray="3 3" strokeWidth={1} fill={BAND} fillOpacity={0.16} isAnimationActive={false} />
          <Radar name="Below range" dataKey="low" stroke={BAND} strokeDasharray="3 3" strokeWidth={1} fill="var(--sd-card)" fillOpacity={1} isAnimationActive={false} />
          <Radar name={name} dataKey="score" stroke="var(--sd-ink)" strokeWidth={2} fill="var(--sd-ink)" fillOpacity={0.05} isAnimationActive={false}
            dot={(props: { cx: number; cy: number; index: number }) => {
              const st = points[props.index]?.status;
              return <circle key={props.index} cx={props.cx} cy={props.cy} r={compact ? 4 : 4.5} stroke="var(--sd-card)" strokeWidth={2} fill={st ? STATUS_DOT[st] : "var(--sd-ink)"} />;
            }} />
          <Tooltip
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
              return p ? <div className="rounded-lg bg-foreground px-3 py-2 text-[12px] text-background shadow-[var(--sd-shadow-3)]">{tip(p)}</div> : null;
            }} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LeafRadar({ farm, season }: { farm: string | null; season?: string | null }) {
  const [blocks, setBlocks] = useState<LeafBlock[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const load = () => {
    void leafVsNorms(farm, season ?? null).then((r) => {
      if (isError(r)) return setError(r.error);
      setError(null);
      setBlocks(r.blocks);
    });
  };
  useEffect(load, [farm, season]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail?.doctype === "Leaf Analysis") load(); };
    window.addEventListener(RECORD_CHANGED, on);
    return () => window.removeEventListener(RECORD_CHANGED, on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Open on the block with the most readings off their range: the one worth looking at first.
  const off = (b: LeafBlock) => b.readings.filter((r) => readStatus(r) !== "Adequate").length;
  const chosen = useMemo(() => {
    if (!blocks?.length) return null;
    return blocks.find((b) => b.block === pick) ?? [...blocks].sort((a, b) => off(b) - off(a))[0];
  }, [blocks, pick]);
  const points: Point[] = useMemo(
    () => (chosen?.readings ?? []).flatMap((r) => {
      const s = score(r);
      return s == null ? [] : [{ nutrient: r.nutrient, score: Math.round(s * 10) / 10, low: INNER, high: OUTER, r, status: readStatus(r) }];
    }),
    [chosen],
  );

  return (
    <Card>
      <CardHeaderRow>
        <CardHeading>
          <CardTitle>Against the leaf norms</CardTitle>
          <CardDescription className="max-w-[60ch]">
            A block's latest analysis, each nutrient on its own spoke. The green band is the normal range on every spoke: a point
            inside it is adequate, toward the centre deficient, past it in excess.
          </CardDescription>
        </CardHeading>
        {blocks && blocks.length > 0 && (
          <CardTools>
            <FilterSelect label="Block" value={chosen?.block ?? ""} onChange={setPick}
              options={blocks.map((b) => ({ value: b.block, label: `${b.block_name}${off(b) ? ` (${off(b)} off)` : ""}` }))} />
          </CardTools>
        )}
      </CardHeaderRow>
      <CardContent>
        {error ? <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>
          : blocks === null ? <ChartSkeleton height={300} />
          : !chosen ? (
            <LeafEmpty title="No leaf analysis yet.">Record one with New leaf analysis; its readings are drawn here against the norms.</LeafEmpty>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0">
                <p className="text-[12.5px] text-[var(--sd-muted)]">
                  <button type="button" className="font-medium text-[var(--sd-ink)] underline-offset-2 hover:underline" onClick={() => openRecord("Leaf Analysis", chosen.name)}>
                    {chosen.block_name}
                  </button>
                  {[chosen.section, chosen.variety].filter(Boolean).length ? `, ${[chosen.section, chosen.variety].filter(Boolean).join(", ")}` : ""}
                  {`. Sampled ${day(chosen.sampling_date)}`}{chosen.laboratory ? ` by ${chosen.laboratory}` : ""}{chosen.submitted ? "." : " (draft)."}
                </p>
                {points.length < 3 ? (
                  <p className="py-8 text-[13px] text-[var(--sd-muted)]">Fewer than three readings have a normal range, too few to draw; they are in the table.</p>
                ) : (
                  <NormsRadar points={points} name={chosen.block_name} height={340}
                    label={`Leaf analysis of ${chosen.block_name} against the norms: ${points.map((p) => `${p.nutrient} ${p.status?.toLowerCase() ?? ""}`).join(", ")}`}
                    tip={(p) => (
                      <>
                        <div className="font-semibold">{p.nutrient}: {fig(p.r.value)} {p.r.unit ?? ""}</div>
                        <div>Normal {fig(p.r.low)} to {fig(p.r.high)} {p.r.unit ?? ""}</div>
                        {p.status && <div>{p.status}</div>}
                      </>
                    )} />
                )}
                <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--sd-muted)]">
                  <li className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-dashed" style={{ borderColor: BAND, background: `color-mix(in oklab, ${BAND} 16%, transparent)` }} />Normal range</li>
                  <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-[var(--sd-ink)]" />{chosen.block_name}</li>
                  <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_DOT.Deficient }} />Deficient</li>
                  <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_DOT.Excess }} />Excess</li>
                </ul>
              </div>
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full text-[12.5px]" aria-label={`Readings of ${chosen.block_name}`}>
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                      <th className="py-1.5 pr-3 font-medium">Nutrient</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Reading</th>
                      <th className="py-1.5 pr-3 text-right font-medium">Normal</th>
                      <th className="py-1.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chosen.readings.map((r) => {
                      const st = readStatus(r);
                      return (
                        <tr key={r.nutrient} className="border-t border-[var(--sd-line)]">
                          <td className="py-1.5 pr-3 font-medium text-[var(--sd-ink)]">{r.nutrient}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{fig(r.value)} <span className="text-[var(--sd-quiet)]">{r.unit ?? ""}</span></td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums text-[var(--sd-muted)]">{r.low != null && r.high != null ? `${fig(r.low)} to ${fig(r.high)}` : "—"}</td>
                          <td className="py-1.5">{st ? <Chip className={STATUS_TONE[st]}>{st}</Chip> : <span className="text-[var(--sd-quiet)]">no norm</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
      </CardContent>
    </Card>
  );
}
