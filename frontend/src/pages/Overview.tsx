import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { KpiCard, KpiGrid } from "@/components/KpiCard";
import { FilterSelect } from "@/components/FilterSelect";
import { RefreshButton } from "@/components/RefreshButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDashboard, getLabour, getOverview, isError, type Boot, type Dashboard, type Labour, type Overview as Data, type PlanRow } from "@/lib/api";
import { OverviewPanels } from "@/pages/OverviewPanels";
import { LeafEmpty } from "@/components/LeafArt";
import { LabourPanel } from "@/pages/Labour";

const kg = (n: number) => `${Math.round(n || 0).toLocaleString()} kg`;
const money = (n: number) => Math.round(n || 0).toLocaleString();

function Plans({ title, hint, rows, empty }: { title: string; hint: string; rows: PlanRow[]; empty: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{hint}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-[13px] text-[var(--sd-muted)]">{empty}</p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                <th className="py-1.5 pr-3 font-medium">Block</th><th className="py-1.5 pr-3 font-medium">Product</th>
                <th className="py-1.5 pr-3 font-medium">Month</th><th className="py-1.5 pr-3 text-right font-medium">Kg</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-[var(--sd-line)]">
                  <td className="py-1.5 pr-3 font-medium">{r.block}</td><td className="py-1.5 pr-3">{r.fertilizer_product_name || r.fertilizer_product}</td>
                  <td className="py-1.5 pr-3">{r.application_month}{r.application_year ? ` ${r.application_year}` : ""}{r.days != null ? (r.days === 0 ? " · this month" : ` · in ${r.days} days`) : ""}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{Math.round(r.total_kg_required || 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

/** The season at a glance: progress, cost against budget, what is due and overdue. */
export function Overview({ boot, farm, onFarm }: { boot: Boot; farm: string | null; onFarm: (farm: string | null) => void }) {
  const [season, setSeason] = useState<string>(boot.seasons.at(-1) ?? "");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [panels, setPanels] = useState<Dashboard | null>(null);
  const [labour, setLabour] = useState<Labour | null>(null);
  const load = () => {
    setLoading(true);
    void getDashboard(farm, season || null).then((r) => setPanels(isError(r) ? null : r));
    void getLabour(farm).then((r) => setLabour(isError(r) ? null : r));
    void getOverview(farm, season || null).then((r) => {
      setLoading(false);
      if (isError(r)) setError(r.error);
      else {
        setError(null);
        setData(r);
      }
    });
  };
  useEffect(load, [farm, season]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data?.summary;
  const k = data?.kpis;
  return (
    <PageShell
      title="Overview"
      eyebrow={farm ?? "Crop Nutrition"}
      description="How the season's feeding stands: plans applied, cost against budget, and what is due next."
      actions={
        <div className="flex items-center gap-2">
          {boot.farms.length > 1 && (
            <FilterSelect label="Farm" value={farm ?? ""} onChange={(v) => onFarm(v || null)} options={boot.farms} allLabel="All farms" />
          )}
          {boot.seasons.length > 0 && <FilterSelect label="Season" value={season} onChange={setSeason} options={boot.seasons} allLabel="All seasons" />}
          <RefreshButton onClick={load} loading={loading} label="overview" />
        </div>
      }
    >
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      {!loading && boot.farms.length === 0 && (
        <LeafEmpty title="No farm plans crop nutrition yet.">
          {boot.can_manage ? "Add one under Settings." : "Ask a farm manager to add one."}
        </LeafEmpty>
      )}
      <KpiGrid cols={4}>
        <KpiCard label="Applied" value={`${s?.pct_applied ?? 0}%`} hint={`${s?.applied ?? 0} of ${s?.total_plans ?? 0} block plans`} loading={loading} tone="good" />
        <KpiCard label="Fertiliser planned" value={kg(s?.total_kg ?? 0)} hint={`${s?.blocks ?? 0} blocks`} loading={loading} />
        <KpiCard label="Overdue" value={k?.overdue ?? 0} hint="plans past their month, not applied" loading={loading} tone={(k?.overdue ?? 0) > 0 ? "critical" : "default"} />
        <KpiCard label="Cost vs budget" value={`${(k?.variance_pct ?? 0) > 0 ? "+" : ""}${k?.variance_pct ?? 0}%`}
          hint={`${money(k?.total_actual ?? 0)} of ${money(k?.total_budget ?? 0)}`} loading={loading} tone={(k?.variance_pct ?? 0) > 0 ? "warning" : "default"} />
      </KpiGrid>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Plans title="Due next" hint={`Block plans due this month or in the next 30 days${(data?.due.upcoming_count ?? 0) > (data?.due.upcoming.length ?? 0) ? ` (the first ${data?.due.upcoming.length} of ${data?.due.upcoming_count})` : ""}.`}
          rows={data?.due.upcoming ?? []} empty="Nothing due in the next 30 days." />
        <Plans title="Overdue" hint={`Block plans whose month has passed without an application${(data?.due.overdue_count ?? 0) > (data?.due.overdue.length ?? 0) ? ` (the ${data?.due.overdue.length} longest overdue of ${data?.due.overdue_count})` : ""}.`}
          rows={data?.due.overdue ?? []} empty="Nothing overdue." />
        <LabourPanel data={labour} farm={farm} />
      </div>
      <OverviewPanels data={panels} loading={loading} />
    </PageShell>
  );
}
