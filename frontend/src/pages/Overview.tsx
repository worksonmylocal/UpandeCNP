import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { FilterSelect } from "@/components/FilterSelect";
import { RefreshButton } from "@/components/RefreshButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getDashboard, getLabour, getOverview, isError, type Boot, type Dashboard, type Labour, type Overview as Data, type PlanRow } from "@/lib/api";
import { OverviewPanels, PlanAppliedPanel } from "@/pages/OverviewPanels";
import { FieldFigure, HeroLeaves, type FieldCallout } from "@/components/FieldFigure";
import { LeafHealth } from "@/components/LeafHealth";
import { LeafEmpty } from "@/components/LeafArt";
import { LabourPanel } from "@/pages/Labour";

const kg = (n: number) => `${Math.round(n || 0).toLocaleString()} kg`;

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

/** Large sums read in thousands or millions: 25,433,060 is 25.4M. */
const short = (n: number) => {
  const a = Math.abs(n || 0);
  return a >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : a >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n || 0).toLocaleString();
};

/**
 * The top of the Overview: the season drawn as a field (FieldFigure), its pointers naming the
 * season's figures (plans applied, fertiliser, overdue, cost against budget) and production's
 * (blocks, area, trees). These are the page's headline numbers; nothing below repeats them.
 */
function FieldHero({ data, panels, loading, season, farm }: { data: Data | null; panels: Dashboard | null; loading: boolean; season: string; farm: string | null }) {
  const s = data?.summary;
  const k = data?.kpis;
  const prod = panels?.production;
  const total = s?.total_plans ?? 0;
  const v = k?.variance_pct ?? 0;
  const callouts: FieldCallout[] = [
    { label: "Plans applied", value: `${Math.round(s?.pct_applied ?? 0)}%`, hint: `${(s?.applied ?? 0).toLocaleString()} of ${total.toLocaleString()} block plans`, tone: "good" },
    { label: "Fertiliser planned", value: kg(s?.total_kg ?? 0), hint: `across ${s?.blocks ?? 0} blocks' plans` },
    { label: "Blocks and area", value: prod ? `${prod.blocks.toLocaleString()} blocks` : "—", hint: prod ? `${prod.area_ha.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha, from production` : "production not linked" },
    { label: "Trees", value: prod ? prod.plants.toLocaleString() : "—", hint: prod ? `${prod.in_cycle} blocks in a crop cycle` : undefined },
    { label: "Overdue", value: `${(k?.overdue ?? 0).toLocaleString()} plans`, hint: "past their month, not applied", tone: (k?.overdue ?? 0) > 0 ? "bad" : "default" },
    { label: "Cost against budget", value: k?.total_budget ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}%` : "No budget",
      hint: k?.total_budget ? `${short(k.total_actual)} spent of ${short(k.total_budget)}` : "add one under Budgets", tone: v > 0 ? "bad" : "default" },
  ];
  return (
    <Card className="relative overflow-hidden" style={{ background: "color-mix(in oklab, var(--sd-sev-moderate) 4%, var(--sd-card))" }}>
      <HeroLeaves className="absolute -right-6 -top-4 w-[220px] opacity-50 md:w-[300px] md:opacity-60" />
      <HeroLeaves className="absolute -bottom-10 -left-10 w-[160px] rotate-180 opacity-30 max-md:hidden" />
      <div className="relative px-4 pb-4 pt-5 md:px-6">
        <div className="max-w-[52ch] pr-24 md:pr-0">
          <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-[var(--sd-ink)]">{season ? `Season ${season} in the field` : "Every season in the field"}{farm ? `, ${farm}` : ""}</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--sd-muted)]">
            Each bed is a twelfth of the season's block plans: in full leaf where applied, pale where still to come, flagged where overdue.
          </p>
        </div>
        {loading && !data ? (
          <Skeleton className="mx-auto mt-4 h-[280px] w-full max-w-[940px] rounded-[var(--sd-radius-lg)]" />
        ) : (
          <FieldFigure key={`${farm}-${season}`} className="mt-2" applied={total ? (s?.applied ?? 0) / total : 0} overdue={total ? (k?.overdue ?? 0) / total : 0}
            callouts={callouts} title={`The season's feeding drawn as a field of ${s?.blocks ?? 0} blocks`} />
        )}
      </div>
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
      <FieldHero data={data} panels={panels} loading={loading} season={season} farm={farm} />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <PlanAppliedPanel data={panels} loading={loading} className="lg:col-span-2" />
        <LeafHealth farm={farm} season={season || null} />
      </div>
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
