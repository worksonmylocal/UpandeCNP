import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { Card, CardContent } from "@/components/ui/card";
import { isError, listBlocks, type BlockRow } from "@/lib/api";
import { BlockFigure, type Callout } from "@/components/BlockFigure";
import { LeafEmpty } from "@/components/LeafArt";

const TH = "py-1.5 pr-3 font-medium";
const THR = "py-1.5 pr-3 text-right font-medium";
const TD = "py-2 pr-3";
const TDR = "py-2 pr-3 text-right tabular-nums";
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" }) : "—");

const n = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1 });

/** The figure's pointers, summed over the blocks shown: production's area, trees and stage, then the season's feeding. */
function totals(rows: BlockRow[]): Callout[] {
  const area = rows.reduce((s, b) => s + (Number(b.area_ha) || 0), 0);
  const trees = rows.reduce((s, b) => s + (Number(b.tree_count) || 0), 0);
  const stages = new Map<string, number>();
  for (const b of rows) if (b.current_stage) stages.set(b.current_stage, (stages.get(b.current_stage) ?? 0) + 1);
  const top = [...stages.entries()].sort((a, b) => b[1] - a[1])[0];
  const plans = rows.reduce((s, b) => s + (b.plans || 0), 0);
  const applied = rows.reduce((s, b) => s + (b.plans_applied || 0), 0);
  return [
    { label: "Area", value: `${n(area)} ha` },
    { label: "Trees", value: trees ? trees.toLocaleString() : "—" },
    { label: "Stage, most blocks", value: top ? `${top[0]} (${top[1]})` : "No crop cycle" },
    { label: "Feeding", value: plans ? `${applied} of ${plans} plans applied` : "No plans this season" },
  ];
}

/** Production's blocks as crop nutrition reads them: the figures every programme is calculated from. */
export function Blocks({ farm, productionUrl }: { farm: string | null; productionUrl: string }) {
  const [rows, setRows] = useState<BlockRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = () => {
    setLoading(true);
    void listBlocks(farm).then((r) => {
      setLoading(false);
      if (isError(r)) return setError(r.error);
      setError(null);
      setRows(r.rows);
    });
  };
  useEffect(load, [farm]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PageShell title="Blocks" eyebrow={farm ?? "Crop Nutrition"}
      description={<>The blocks of the sections using crop nutrition. Area and trees from each block, variety, stage and week from its crop cycle, last year's yield from its harvests, labour from its work records; then where each stands in this season's feeding. Blocks are kept in <a className="underline" href={productionUrl}>Production</a>.</>}
      actions={<RefreshButton onClick={load} loading={loading} label="blocks" />}>
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      {rows && rows.length > 0 && (
        <Card>
          <CardContent className="pt-4">
            <BlockFigure title={`The ${rows.length} blocks${farm ? ` on ${farm}` : ""} at a glance`} callouts={totals(rows)} />
            <p className="mt-2 text-center text-[11.5px] text-[var(--sd-quiet)]">
              {rows.length} blocks{farm ? ` on ${farm}` : ""}: area, trees and stage from production, feeding from this season's plans.
            </p>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="pt-4">
          {rows === null ? <RowsSkeleton rows={6} /> : rows.length === 0 ? (
            <LeafEmpty title={`No blocks${farm ? ` on ${farm}` : ""}.`}>
              Blocks come from production: a section switched on for crop nutrition brings its blocks here.
            </LeafEmpty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[64rem] text-[12.5px]">
                <thead>
                  <tr className="text-left text-[10.5px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                    <th colSpan={11} className="pb-1 font-medium">From production</th>
                    <th colSpan={3} className="border-l border-[var(--sd-line)] pb-1 pl-3 font-medium">Crop nutrition</th>
                  </tr>
                  <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                    <th className={TH}>Block</th><th className={TH}>Section</th><th className={TH}>Farm</th>
                    <th className={THR}>Area (ha)</th><th className={THR}>Trees</th><th className={TH}>Variety</th><th className={THR}>Planted</th>
                    <th className={TH}>Stage</th><th className={THR}>Week</th><th className={THR}>Last year (kg/ha)</th>
                    <th className={THR} title="Casual labour person-days on the block in the last 30 days">Labour (30d)</th>
                    <th className={`${TH} border-l border-[var(--sd-line)] pl-3`}>Profile</th><th className={THR}>Plans applied</th><th className={TH}>Last applied</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.name} className="border-t border-[var(--sd-line)]">
                      <td className="py-2 pr-3 font-medium text-[var(--sd-ink)]">{b.block_name}</td><td className={TD}>{b.section_name ?? b.section ?? "—"}</td>
                      <td className={TD}>{b.farm ?? "—"}</td><td className={TDR}>{b.area_ha || "—"}</td>
                      <td className={TDR}>{b.tree_count ? b.tree_count.toLocaleString() : "—"}</td>
                      <td className={TD}>{b.variety ?? "—"}</td><td className={TDR}>{b.planting_year ?? "—"}</td>
                      <td className={TD}>{b.current_stage ?? "—"}{b.days_to_harvest != null && b.days_to_harvest >= 0 ? <span className="ml-1 text-[var(--sd-quiet)]">· harvest in {b.days_to_harvest}d</span> : null}</td>
                      <td className={TDR}>{b.cycle_week ?? "—"}</td>
                      <td className={TDR}>{b.previous_year_yield_kg_ha ? b.previous_year_yield_kg_ha.toLocaleString() : "—"}</td>
                      <td className={TDR}>{b.labour_person_days || "—"}</td>
                      <td className={`${TD} border-l border-[var(--sd-line)] pl-3`}>{b.crop ?? <span className="text-[var(--sd-data-red)]">none</span>}</td>
                      <td className={TDR}>{b.plans ? `${b.plans_applied} / ${b.plans}` : "—"}</td>
                      <td className={TD}>{day(b.last_application)}{b.last_leaf_analysis ? <span className="block text-[11px] text-[var(--sd-quiet)]">leaf {day(b.last_leaf_analysis)}</span> : null}</td>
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
