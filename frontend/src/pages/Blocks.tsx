import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { Card, CardContent } from "@/components/ui/card";
import { isError, listBlocks, type BlockRow } from "@/lib/api";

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
      description={<>Area and trees from each block, variety and planting year from its crop cycle, last year's yield from its harvests. Blocks are kept in <a className="underline" href={productionUrl}>Production</a>.</>}
      actions={<RefreshButton onClick={load} loading={loading} label="blocks" />}>
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      <Card>
        <CardContent className="pt-4">
          {rows === null ? <RowsSkeleton rows={6} /> : rows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--sd-muted)]">No blocks{farm ? ` on ${farm}` : ""}.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[44rem] text-[12.5px]">
                <thead><tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                  <th className="py-1.5 pr-3 font-medium">Block</th><th className="py-1.5 pr-3 font-medium">Section</th><th className="py-1.5 pr-3 font-medium">Farm</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Area (ha)</th><th className="py-1.5 pr-3 text-right font-medium">Trees</th>
                  <th className="py-1.5 pr-3 font-medium">Variety</th><th className="py-1.5 pr-3 text-right font-medium">Planted</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Last year (kg/ha)</th><th className="py-1.5 pr-3 font-medium">Profile</th>
                </tr></thead>
                <tbody>
                  {rows.map((b) => (
                    <tr key={b.name} className="border-t border-[var(--sd-line)]">
                      <td className="py-2 pr-3 font-medium text-[var(--sd-ink)]">{b.block_name}</td><td className="py-2 pr-3">{b.section ?? "—"}</td>
                      <td className="py-2 pr-3">{b.farm ?? "—"}</td><td className="py-2 pr-3 text-right tabular-nums">{b.area_ha || "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{b.tree_count ? b.tree_count.toLocaleString() : "—"}</td>
                      <td className="py-2 pr-3">{b.variety ?? "—"}</td><td className="py-2 pr-3 text-right tabular-nums">{b.planting_year ?? "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{b.previous_year_yield_kg_ha ? b.previous_year_yield_kg_ha.toLocaleString() : "—"}</td>
                      <td className="py-2 pr-3">{b.crop ?? <span className="text-[var(--sd-data-red)]">none</span>}</td>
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
