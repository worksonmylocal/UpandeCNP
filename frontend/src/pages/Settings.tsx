import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { LinkInput } from "@/components/LinkInput";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FilterSelect } from "@/components/FilterSelect";
import { getSettings, isError, saveSettings, type ApproverRow, type FarmRow, type LabourNorm, type Settings as Data } from "@/lib/api";

const TH = "py-1.5 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--sd-quiet)]";
const EMPTY_FARM: FarmRow = { farm: "", is_active: 1, farm_manager: null, warehouse: null, default_profile: null, external_farm_code: null };
const EMPTY_NORM: LabourNorm = { activity: "", application_method: null, basis: "", man_days_per_unit: 0, uom: null, wm_activity: null };
const NO_METHOD = "Any method";

/** Crop Nutrition's settings: the farms that plan feeding, who signs a programme, and the alert thresholds. */
export function Settings() {
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void getSettings().then((r) => {
      if (isError(r)) setError(r.error);
      else {
        setData(r);
        setSaved(JSON.stringify(r));
      }
    });
  }, []);
  const dirty = !!data && JSON.stringify(data) !== saved;
  const set = (patch: Partial<Data>) => setData((d) => (d ? { ...d, ...patch } : d));
  const setFarm = (i: number, patch: Partial<FarmRow>) => set({ farms: data!.farms.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const setNorm = (i: number, patch: Partial<LabourNorm>) => set({ labour_norms: data!.labour_norms.map((n, j) => (j === i ? { ...n, ...patch } : n)) });
  const setApprover = (i: number, patch: Partial<ApproverRow>) =>
    set({ programme_approvers: data!.programme_approvers.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const save = async () => {
    if (!data) return;
    setSaving(true);
    const r = await saveSettings(data);
    setSaving(false);
    if (isError(r)) toast.show(r.error, "error");
    else {
      setData(r);
      setSaved(JSON.stringify(r));
      toast.show("Settings saved.", "ok");
    }
  };

  return (
    <PageShell title="Settings" description="The farms that plan crop nutrition, who signs a programme off, when a season starts and an alert is raised, and how much labour each activity takes."
      actions={<Button type="button" disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>}>
      {error && <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      {data && (
        <div className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Farms</CardTitle>
              <CardDescription>
                Each farm that plans its feeding here, with its manager and the store fertiliser is issued from. Adding a farm also
                makes its "&lt;Farm&gt; Agronomist" role, which limits an agronomist to that farm.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-[12.5px]">
                  <thead><tr><th className={TH}>Farm</th><th className={TH}>Active</th><th className={TH}>Farm manager</th><th className={TH}>Fertiliser store</th><th className={TH}>Default profile</th><th className={TH}>External code</th><th /></tr></thead>
                  <tbody>
                    {data.farms.map((f, i) => (
                      <tr key={i} className="border-t border-[var(--sd-line)]">
                        <td className="py-1 pr-2"><LinkInput doctype="Farm" label={`Farm ${i + 1}`} value={f.farm || null} onChange={(v) => setFarm(i, { farm: v ?? "" })} className="h-8" /></td>
                        <td className="py-1 pr-2"><Switch aria-label={`Active ${f.farm}`} checked={!!f.is_active} onCheckedChange={(v) => setFarm(i, { is_active: v ? 1 : 0 })} /></td>
                        <td className="py-1 pr-2"><LinkInput doctype="User" label={`Farm manager for ${f.farm}`} value={f.farm_manager} onChange={(v) => setFarm(i, { farm_manager: v })} className="h-8" /></td>
                        <td className="py-1 pr-2"><LinkInput doctype="Warehouse" label={`Fertiliser store for ${f.farm}`} value={f.warehouse} onChange={(v) => setFarm(i, { warehouse: v })} className="h-8" /></td>
                        <td className="py-1 pr-2"><LinkInput doctype="Nutrition Profile" label={`Default profile for ${f.farm}`} value={f.default_profile} onChange={(v) => setFarm(i, { default_profile: v })} className="h-8" /></td>
                        <td className="py-1 pr-2"><Input aria-label={`External code for ${f.farm}`} className="h-8 w-28" value={f.external_farm_code ?? ""} onChange={(e) => setFarm(i, { external_farm_code: e.target.value || null })} /></td>
                        <td className="py-1 text-right"><button type="button" aria-label={`Remove ${f.farm || "farm"}`} className="p-1 text-[var(--sd-quiet)] hover:text-[var(--sd-data-red)]" onClick={() => set({ farms: data.farms.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => set({ farms: [...data.farms, { ...EMPTY_FARM }] })}><Plus className="h-3.5 w-3.5" /> Add farm</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Programme sign-off</CardTitle>
              <CardDescription>Everyone listed signs a Fertilizer Programme before it can be submitted. Each person signs only their own row.</CardDescription>
            </CardHeader>
            <CardContent>
              {data.programme_approvers.length === 0 && <p className="mb-2 text-[13px] text-[var(--sd-muted)]">Nobody yet: programmes can be submitted without a sign-off.</p>}
              {data.programme_approvers.map((a, i) => (
                <div key={i} className="mb-2 flex items-center gap-2">
                  <LinkInput doctype="User" label={`Approver ${i + 1}`} value={a.approver || null} onChange={(v) => setApprover(i, { approver: v ?? "" })} className="h-8 w-64" />
                  <Input aria-label={`Title of approver ${i + 1}`} className="h-8 w-56" placeholder="Title, e.g. Farm Manager" value={a.title ?? ""} onChange={(e) => setApprover(i, { title: e.target.value || null })} />
                  <button type="button" aria-label={`Remove approver ${i + 1}`} className="p-1 text-[var(--sd-quiet)] hover:text-[var(--sd-data-red)]" onClick={() => set({ programme_approvers: data.programme_approvers.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <Button type="button" size="sm" variant="ghost" onClick={() => set({ programme_approvers: [...data.programme_approvers, { approver: "", title: null }] })}><Plus className="h-3.5 w-3.5" /> Add approver</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Season, alerts and approval</CardTitle>
              <CardDescription>When a season starts, when a plan counts as due soon, when an application's quantity is flagged, and whether programmes go through the review workflow.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-[12.5px]">Season starts in
                <FilterSelect label="Season starts in" className="w-40" value={data.season_start_month ?? ""} onChange={(v) => set({ season_start_month: v || null })} options={data.choices.season_start_month} />
                <span className="text-[11.5px] text-[var(--sd-muted)]">A season named 2026/2027 starts in this month of 2026; rounds in earlier months fall in 2027.</span></label>
              <label className="grid gap-1 text-[12.5px]">Days ahead a plan counts as due
                <Input type="number" min="0" className="h-8 w-28" value={data.upcoming_alert_days ?? ""} onChange={(e) => set({ upcoming_alert_days: e.target.value === "" ? null : Number(e.target.value) })} /></label>
              <label className="grid gap-1 text-[12.5px]">Variance flagged above (%)
                <Input type="number" min="0" className="h-8 w-28" value={data.variance_threshold_pct ?? ""} onChange={(e) => set({ variance_threshold_pct: e.target.value === "" ? null : Number(e.target.value) })} /></label>
              <label className="flex items-center gap-2 text-[12.5px]"><Switch checked={!!data.require_programme_approval} onCheckedChange={(v) => set({ require_programme_approval: v ? 1 : 0 })} /> Programmes go through the review workflow</label>
              <label className="grid gap-1 text-[12.5px]">Work on one farm only
                <LinkInput doctype="Farm" label="Scope farm" value={data.scope_farm} onChange={(v) => set({ scope_farm: v })} className="h-8 w-64" placeholder="Every farm" /></label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Chemistry</CardTitle>
              <CardDescription>Where a compound's formula, mass and structure come from.</CardDescription>
            </CardHeader>
            <CardContent>
              <label className="grid gap-1 text-[12.5px]">
                <span className="flex items-center gap-2"><Switch checked={!!data.lookup_pubchem} onCheckedChange={(v) => set({ lookup_pubchem: v ? 1 : 0 })} /> Look up structures on PubChem</span>
                <span className="max-w-[68ch] text-[11.5px] text-[var(--sd-muted)]">
                  On: a compound can be fetched from PubChem's public service by its name or CID (nothing else is sent) and is kept here, so the app never calls PubChem from a browser. Off: compounds are entered by hand.
                </span>
              </label>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Labour</CardTitle>
              <CardDescription>
                How much labour each activity takes. Only activities with a norm count as labour; a norm for a method applies to that
                method, one without a method to the rest.{data.wm_installed ? " The labour the plans need is sent to Work Management to be planned, costed and paid." : ""}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                {data.wm_installed && (
                  <label className="flex items-center gap-2 text-[12.5px]"><Switch checked={!!data.labour_to_work_management} onCheckedChange={(v) => set({ labour_to_work_management: v ? 1 : 0 })} /> Send labour needs to Work Management</label>
                )}
                <label className="grid gap-1 text-[12.5px]">Plan labour this many weeks ahead
                  <Input type="number" min="1" className="h-8 w-28" value={data.labour_horizon_weeks ?? ""} onChange={(e) => set({ labour_horizon_weeks: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                {data.wm_installed && (
                  <label className="grid gap-1 text-[12.5px]">
                    <span className="flex items-center gap-2"><Switch checked={!!data.labour_follow_production} onCheckedChange={(v) => set({ labour_follow_production: v ? 1 : 0 })} /> Follow production's labour mode</span>
                    <span className="text-[11.5px] text-[var(--sd-muted)]">
                      On: labour goes to Work Management only while production sends its own labour there (Labour mode
                      {data.production_labour_mode ? ` is now ${data.production_labour_mode}` : ""}); otherwise the needs are kept here with a note. Off: the switch above alone decides.
                    </span>
                  </label>
                )}
                <div className="grid gap-1 text-[12.5px]">
                  <span>Monthly rounds{data.wm_installed ? " in Work Management" : ""}</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <FilterSelect label="Monthly rounds" className="w-40" value={data.labour_monthly_rounds ?? ""} onChange={(v) => set({ labour_monthly_rounds: v || null })} options={data.choices.labour_monthly_rounds} />
                    {data.labour_monthly_rounds !== "Whole month" && (
                      <label className="flex items-center gap-2">Week of the month
                        <Input type="number" min="1" max="4" aria-label="Week of the month" className="h-8 w-20" value={data.labour_round_week ?? ""} onChange={(e) => set({ labour_round_week: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                    )}
                  </div>
                  <span className="text-[11.5px] text-[var(--sd-muted)]">
                    A fertiliser plan names a month. One week: it is planned over one Monday-to-Sunday week, the Nth (1 to 4) whose Monday is in
                    that month; once that week has passed, the current week while the month lasts. Whole month: over the month.
                  </span>
                </div>
                <label className="grid gap-1 text-[12.5px]">Planned person-days
                  <FilterSelect label="Planned person-days" className="w-56" value={data.labour_person_days ?? ""} onChange={(v) => set({ labour_person_days: v || null })}
                    options={data.choices.labour_person_days.filter((o) => !(data.keep_decimals_note && o === "Keep decimals" && data.labour_person_days !== o))} />
                  <span className="text-[11.5px] text-[var(--sd-muted)]">
                    Each need's person-days (quantity / daily target) as shown here{data.wm_installed ? " and set on its Work Management planner" : ""}.
                    {data.keep_decimals_note ? ` ${data.keep_decimals_note}` : ""}
                  </span>
                </label>
              </div>
              {data.labour_norms.length === 0 && <p className="mb-2 text-[13px] text-[var(--sd-muted)]">No norms yet: no labour is counted.</p>}
              {data.labour_norms.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[52rem] text-[12.5px]">
                    <thead><tr><th className={TH}>Activity</th><th className={TH}>Method</th><th className={TH}>Per</th><th className={TH}>Man-days per unit</th>{data.wm_installed && <><th className={TH}>Work Management unit</th><th className={TH}>Work Management activity</th></>}<th /></tr></thead>
                    <tbody>
                      {data.labour_norms.map((n, i) => (
                        <tr key={i} className="border-t border-[var(--sd-line)]">
                          <td className="py-1 pr-2"><FilterSelect label={`Activity ${i + 1}`} className="w-44" value={n.activity} onChange={(v) => setNorm(i, { activity: v })} options={data.choices.activity} /></td>
                          <td className="py-1 pr-2"><FilterSelect label={`Method ${i + 1}`} className="w-40" value={n.application_method ?? ""} allLabel={NO_METHOD} onChange={(v) => setNorm(i, { application_method: v || null })} options={data.choices.application_method} /></td>
                          <td className="py-1 pr-2"><FilterSelect label={`Per ${i + 1}`} className="w-32" value={n.basis} onChange={(v) => setNorm(i, { basis: v })} options={data.choices.basis} /></td>
                          <td className="py-1 pr-2"><Input type="number" min="0" step="any" aria-label={`Man-days per unit ${i + 1}`} className="h-8 w-28" value={n.man_days_per_unit ?? ""} onChange={(e) => setNorm(i, { man_days_per_unit: Number(e.target.value) || 0 })} /></td>
                          {data.wm_installed && (
                            <>
                              <td className="py-1 pr-2"><LinkInput doctype="UOM" label={`Work Management unit ${i + 1}`} value={n.uom} onChange={(v) => setNorm(i, { uom: v })} className="h-8 w-36" /></td>
                              <td className="py-1 pr-2"><Input aria-label={`Work Management activity ${i + 1}`} className="h-8 w-48" placeholder={n.activity || "Same as the activity"} value={n.wm_activity ?? ""} onChange={(e) => setNorm(i, { wm_activity: e.target.value || null })} /></td>
                            </>
                          )}
                          <td className="py-1 text-right"><button type="button" aria-label={`Remove norm ${i + 1}`} className="p-1 text-[var(--sd-quiet)] hover:text-[var(--sd-data-red)]" onClick={() => set({ labour_norms: data.labour_norms.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => set({ labour_norms: [...data.labour_norms, { ...EMPTY_NORM }] })}><Plus className="h-3.5 w-3.5" /> Add norm</Button>
            </CardContent>
          </Card>
        </div>
      )}
    </PageShell>
  );
}
