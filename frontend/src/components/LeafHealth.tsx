import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeaderRow, CardHeading, CardTitle, CardTools } from "@/components/ui/card";
import { ChartSkeleton } from "@/components/Loading";
import { LeafSprig } from "@/components/LeafArt";
import { INNER, NormsRadar, OUTER, STATUS_DOT, readStatus, score, type Point } from "@/components/LeafRadar";
import { isError, leafVsNorms, type LeafBlock } from "@/lib/api";
import { routeHash } from "@/lib/router";

/**
 * The farm's leaf health at a glance, for the Overview: every block's latest
 * analysis (leaf_vs_norms) folded into one line on the norms radar, and for
 * each nutrient how many blocks read low or high. The radar's spokes are each
 * scaled to their own normal range (see LeafRadar), so the farm's line is the
 * average of those scaled positions: where it dips inside the band, the farm
 * as a whole reads low.
 */

interface Row { nutrient: string; avg: number; low: number; ok: number; high: number; n: number }

function fold(blocks: LeafBlock[]): Row[] {
  const by = new Map<string, Row & { sum: number }>();
  for (const b of blocks) {
    for (const r of b.readings) {
      const s = score(r);
      const st = readStatus(r);
      if (s == null || st == null) continue;
      const row = by.get(r.nutrient) ?? { nutrient: r.nutrient, avg: 0, low: 0, ok: 0, high: 0, n: 0, sum: 0 };
      row.sum += s;
      row.n += 1;
      if (st === "Deficient") row.low += 1;
      else if (st === "Excess") row.high += 1;
      else row.ok += 1;
      by.set(r.nutrient, row);
    }
  }
  return [...by.values()].map(({ sum, ...r }) => ({ ...r, avg: Math.round((sum / r.n) * 10) / 10 }));
}

const SEG = [
  { key: "low", label: "deficient", color: STATUS_DOT.Deficient },
  { key: "ok", label: "adequate", color: "var(--sd-pistachio-2)" },
  { key: "high", label: "in excess", color: STATUS_DOT.Excess },
] as const;

export function LeafHealth({ farm, season }: { farm: string | null; season: string | null }) {
  const [blocks, setBlocks] = useState<LeafBlock[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBlocks(null);
    void leafVsNorms(farm, season).then((r) => {
      if (isError(r)) return setError(r.error);
      setError(null);
      setBlocks(r.blocks);
    });
  }, [farm, season]);

  const rows = useMemo(() => fold(blocks ?? []), [blocks]);
  const points: Point[] = rows.map((r) => ({
    nutrient: r.nutrient, score: r.avg, low: INNER, high: OUTER,
    r: { nutrient: r.nutrient, value: r.avg, unit: null, low: INNER, high: OUTER, status: null },
    status: r.avg < INNER ? "Deficient" : r.avg > OUTER ? "Excess" : "Adequate",
  }));
  const byNutrient = new Map(rows.map((r) => [r.nutrient, r]));
  const worst = useMemo(() => {
    const off = (b: LeafBlock) => b.readings.filter((r) => { const st = readStatus(r); return st === "Deficient" || st === "Excess"; }).length;
    const top = [...(blocks ?? [])].sort((a, b) => off(b) - off(a))[0];
    return top && off(top) ? { name: top.block_name, off: off(top) } : null;
  }, [blocks]);
  const leafHref = routeHash("leaf", farm);

  return (
    <Card className="flex flex-col">
      <CardHeaderRow>
        <CardHeading>
          <CardTitle className="flex items-center gap-2"><LeafSprig />Leaf health</CardTitle>
          <CardDescription>
            {blocks?.length ? `The latest analysis of ${blocks.length} blocks. The farm's line against the normal band, then blocks low or high per nutrient.` : "Each block's latest leaf analysis against the norms."}
          </CardDescription>
        </CardHeading>
        <CardTools>
          <a href={leafHref} className="whitespace-nowrap text-[12px] font-medium text-[var(--sd-muted)] underline underline-offset-2 hover:text-[var(--sd-ink)]">Leaf analysis</a>
        </CardTools>
      </CardHeaderRow>
      <CardContent className="flex-1">
        {error ? <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>
          : blocks === null ? <ChartSkeleton height={220} />
          : points.length < 3 ? (
            <p className="text-[13px] text-[var(--sd-muted)]">
              No leaf analysis with normal ranges for this season yet. <a className="underline" href={leafHref}>Record one under Leaf analysis.</a>
            </p>
          ) : (
            <>
              <NormsRadar compact points={points} name="Farm average" height={240}
                label={`Farm average against the leaf norms: ${rows.map((r) => `${r.nutrient} ${r.low} deficient, ${r.high} in excess of ${r.n}`).join("; ")}`}
                tip={(p) => {
                  const r = byNutrient.get(p.nutrient)!;
                  return (
                    <>
                      <div className="font-semibold">{p.nutrient}: farm average {p.status === "Adequate" ? "within" : p.status === "Deficient" ? "below" : "above"} the range</div>
                      <div>{r.low} deficient, {r.ok} adequate, {r.high} in excess, of {r.n} blocks</div>
                    </>
                  );
                }} />
              <ul className="mb-2 mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-[var(--sd-muted)]">
                {SEG.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.label[0].toUpperCase() + s.label.slice(1)}</li>)}
              </ul>
              <ul className="grid gap-1.5" aria-label="Blocks per nutrient by status">
                {rows.map((r) => (
                  <li key={r.nutrient} className="grid grid-cols-[2.2rem_1fr_auto] items-center gap-2 text-[12px]"
                    title={`${r.nutrient}: ${r.low} deficient, ${r.ok} adequate, ${r.high} in excess of ${r.n} blocks`}>
                    <span className="font-medium text-[var(--sd-ink)]">{r.nutrient}</span>
                    <span className="flex h-2 gap-[2px] overflow-hidden rounded-[4px]">
                      {SEG.map((s) => r[s.key] > 0 && <span key={s.key} style={{ flexGrow: r[s.key], background: s.color }} />)}
                    </span>
                    <span className="min-w-[6.5rem] text-right tabular-nums text-[var(--sd-muted)]">
                      {r.low ? `${r.low} low` : ""}{r.low && r.high ? ", " : ""}{r.high ? `${r.high} high` : ""}{!r.low && !r.high ? "all in range" : ""}
                    </span>
                  </li>
                ))}
              </ul>
              {worst && (
                <p className="mt-3 text-[12px] text-[var(--sd-muted)]">
                  Furthest off: <a className="font-medium text-[var(--sd-ink)] underline underline-offset-2" href={leafHref}>{worst.name}</a>, {worst.off} nutrient{worst.off === 1 ? "" : "s"} out of range.
                </p>
              )}
            </>
          )}
      </CardContent>
    </Card>
  );
}
