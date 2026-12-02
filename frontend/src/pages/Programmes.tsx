import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Circle, Download, ExternalLink, Plus, Trash2 } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { SearchInput } from "@/components/SearchInput";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { FilterSelect } from "@/components/FilterSelect";
import { Chip, Field, TONE } from "@/components/StatusKit";
import { useToast } from "@/components/Toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  getProgramme, isError, listRecords, newProgramme, productChoices, programmeExcelUrl, programmeForm, programmeStep, rateGrid, saveRates,
  type Boot, type NewProgramme, type Programme, type ProductChoices, type ProgrammeForm, type RateGrid, type Row, type StepKey,
} from "@/lib/api";
import { openRecord, RECORD_CHANGED } from "@/lib/open-record";

const TH = "py-1.5 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--sd-quiet)]";
const TD = "py-2 pr-3";
const num = (n: number | null | undefined) => Math.round(Number(n) || 0).toLocaleString();

function stateOf(p: { docstatus: number | string | null; workflow_state?: string | null }) {
  const d = Number(p.docstatus);
  if (d === 2) return { label: "Cancelled", tone: TONE.quiet };
  if (d === 1) return { label: p.workflow_state && p.workflow_state !== "Approved" ? p.workflow_state : "In the field", tone: TONE.ok };
  if (p.workflow_state && p.workflow_state !== "Draft") return { label: p.workflow_state, tone: TONE.warn };
  return { label: "Draft", tone: TONE.quiet };
}

function thisSeason() {
  const y = new Date().getFullYear();
  return `${y}/${y + 1}`;
}

/** Programmes: the list, and (with ?p=) the builder that makes one, from blocks to the field. */
export function Programmes({ boot, farm, p, go }: { boot: Boot; farm: string | null; p: string | null; go: (p: string | null) => void }) {
  return p ? <Builder name={p} onBack={() => go(null)} onGone={() => go(null)} /> : <List boot={boot} farm={farm} onOpen={go} />;
}

// -- the list --------------------------------------------------------------------------------------------

function List({ boot, farm, onOpen }: { boot: Boot; farm: string | null; onOpen: (name: string) => void }) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const load = () => {
    setLoading(true);
    void listRecords("Fertilizer Programme", farm, search, 0, 200).then((r) => {
      setLoading(false);
      if (isError(r)) return setError(r.error);
      setError(null);
      setRows(r.rows);
      setCanCreate(r.can_create);
    });
  };
  useEffect(load, [farm, search]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell title="Programmes" eyebrow={farm ?? "Crop Nutrition"}
      description="A season's feeding plan for a farm: built here from the blocks, the nutrition profile and the calendar, signed off, then sent to the field as block plans."
      actions={
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Search programmes" />
          <RefreshButton onClick={load} loading={loading} label="programmes" />
          {canCreate && boot.farms.length > 0 && (
            <Button type="button" size="sm" onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> New programme</Button>
          )}
        </div>
      }>
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      <Card>
        <CardContent className="pt-4">
          {rows === null ? <RowsSkeleton rows={5} /> : rows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--sd-muted)]">
              {search ? "Nothing matches this search." : boot.farms.length ? "No programmes yet. Start one with New programme." : "No farm plans crop nutrition yet: add one under Settings."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-[12.5px]">
                <thead><tr><th className={TH}>Programme</th><th className={TH}>Farm</th><th className={TH}>Season</th><th className={TH}>Covers</th><th className={`${TH} text-right`} title="From production">Blocks</th><th className={`${TH} text-right`} title="From production">Ha</th><th className={TH}>Status</th></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const s = stateOf({ docstatus: r.docstatus as number, workflow_state: r.workflow_state as string | null });
                    return (
                      <tr key={String(r.name)} className="cursor-pointer border-t border-[var(--sd-line)] hover:bg-[var(--sd-bg-soft)]" onClick={() => onOpen(String(r.name))}>
                        <td className={`${TD} font-medium`}>{r.name}</td>
                        <td className={TD}>{r.farm}</td>
                        <td className={TD}>{r.season}</td>
                        <td className={TD}>{r.scope_type}{r.scope_type === "Section" && r.scope_section ? ` · ${r.scope_section}` : ""}{r.scope_type === "Block" && r.scope_block ? ` · ${r.scope_block}` : ""}{r.programme_type === "Micro" ? " · micro" : ""}</td>
                        <td className={`${TD} text-right tabular-nums text-[var(--sd-muted)]`}>{r.ctx_blocks ? Number(r.ctx_blocks).toLocaleString() : "—"}</td>
                        <td className={`${TD} text-right tabular-nums text-[var(--sd-muted)]`}>{r.ctx_area_ha ? Number(r.ctx_area_ha).toLocaleString(undefined, { maximumFractionDigits: 1 }) : "—"}</td>
                        <td className={TD}><Chip className={s.tone}>{s.label}</Chip></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
      {creating && <NewProgrammeDialog boot={boot} farm={farm} onClose={() => setCreating(false)} onMade={(n) => { setCreating(false); onOpen(n); }} />}
    </PageShell>
  );
}

// -- a new programme -------------------------------------------------------------------------------------

function NewProgrammeDialog({ boot, farm, onClose, onMade }: { boot: Boot; farm: string | null; onClose: () => void; onMade: (name: string) => void }) {
  const toast = useToast();
  const [d, setD] = useState<NewProgramme>({
    farm: farm ?? boot.farms[0] ?? "", season: boot.seasons.at(-1) ?? thisSeason(), crop: "", production_calendar: "",
    scope_type: "Entire Farm", period_type: "Full Year",
  });
  const [form, setForm] = useState<ProgrammeForm | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<NewProgramme>) => setD((x) => ({ ...x, ...patch }));
  useEffect(() => {
    if (!d.farm) return;
    void programmeForm(d.farm).then((r) => {
      if (isError(r)) return toast.show(r.error, "error");
      setForm(r);
      setD((x) => ({
        ...x,
        crop: x.crop || r.default_profile || (r.profiles.length === 1 ? r.profiles[0].name : ""),
        production_calendar: r.calendars.find((c) => c.season === x.season)?.name ?? r.calendars[0]?.name ?? "",
      }));
    });
  }, [d.farm]); // eslint-disable-line react-hooks/exhaustive-deps

  const missing = [!d.farm && "a farm", !d.season && "a season", !d.crop && "a nutrition profile", !d.production_calendar && "a nutrition calendar",
    d.scope_type === "Section" && !d.scope_section && "the section", d.scope_type === "Block" && !d.scope_block && "the block",
    d.period_type === "Custom Period" && !(d.start_month && d.end_month) && "the months"].filter(Boolean) as string[];
  const create = async () => {
    setSaving(true);
    const r = await newProgramme(d);
    setSaving(false);
    if (isError(r)) toast.show(r.error, "error");
    else onMade(r.name);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>New programme</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Farm">
            <FilterSelect label="Farm" value={d.farm} onChange={(v) => set({ farm: v, scope_section: null, scope_block: null })} options={boot.farms} />
          </Field>
          <Field label="Season" hint="As the calendar names it, e.g. 2026/2027.">
            <Input value={d.season} onChange={(e) => set({ season: e.target.value })} />
          </Field>
          <Field label="Nutrition profile" hint="The crop's rates, yield tiers and products.">
            <FilterSelect label="Nutrition profile" value={d.crop} onChange={(v) => set({ crop: v })}
              options={(form?.profiles ?? []).map((p) => ({ value: p.name, label: p.crop_name + (p.section ? ` · ${p.section}` : "") }))} />
          </Field>
          <Field label="Nutrition calendar" hint="Which months each nutrient goes on.">
            <FilterSelect label="Nutrition calendar" value={d.production_calendar} onChange={(v) => set({ production_calendar: v })}
              options={(form?.calendars ?? []).map((c) => ({ value: c.name, label: `${c.season} · ${c.farm}` }))} />
          </Field>
          <Field label="Covers">
            <FilterSelect label="Covers" value={d.scope_type} onChange={(v) => set({ scope_type: v, scope_section: null, scope_block: null })}
              options={["Entire Farm", "Section", "Block"]} />
          </Field>
          {d.scope_type === "Section" && (
            <Field label="Section">
              <FilterSelect label="Section" value={d.scope_section ?? ""} onChange={(v) => set({ scope_section: v })}
                options={(form?.sections ?? []).map((s) => ({ value: s.name, label: s.label }))} />
            </Field>
          )}
          {d.scope_type === "Block" && (
            <Field label="Block">
              <FilterSelect label="Block" value={d.scope_block ?? ""} onChange={(v) => set({ scope_block: v })}
                options={(form?.blocks ?? []).map((b) => ({ value: b.name, label: b.label, group: b.section ?? undefined }))} />
            </Field>
          )}
          <Field label="Period">
            <FilterSelect label="Period" value={d.period_type} onChange={(v) => set({ period_type: v })} options={["Full Year", "Custom Period"]} />
          </Field>
          {d.period_type === "Custom Period" && (
            <div className="grid grid-cols-2 gap-2 sm:col-span-2">
              <Field label="From"><FilterSelect label="From" value={d.start_month ?? ""} onChange={(v) => set({ start_month: v })} options={form?.months ?? []} /></Field>
              <Field label="To"><FilterSelect label="To" value={d.end_month ?? ""} onChange={(v) => set({ end_month: v })} options={form?.months ?? []} /></Field>
            </div>
          )}
        </div>
        {form && form.calendars.length === 0 && (
          <p className="text-[12.5px] text-[var(--sd-sev-high)]">This farm has no nutrition calendar yet: make one under Nutrition Calendars first.</p>
        )}
        <div className="flex items-center justify-end gap-2">
          {missing.length > 0 && <span className="mr-auto text-[12px] text-[var(--sd-quiet)]">Still needs {missing.join(", ")}.</span>}
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={missing.length > 0 || saving} onClick={() => void create()}>{saving ? "Starting…" : "Start programme"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// -- the builder -----------------------------------------------------------------------------------------

const STEP_HELP: Record<string, string> = {
  pull_blocks: "Takes the blocks from production: area, trees, variety, last year's yield.",
  load_products: "Lists the fertiliser products the nutrition profile's rules call for.",
  choose_items: "Pick which store item each product is drawn from; the stock shows as you choose.",
  calculate: "Works out each block's kg by yield tier and leaf results, split over the calendar's months.",
};

function Builder({ name, onBack, onGone }: { name: string; onBack: () => void; onGone: () => void }) {
  const toast = useToast();
  const [p, setP] = useState<Programme | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [only, setOnly] = useState("");
  const [choosing, setChoosing] = useState<string | null>(null);
  const [gridKey, setGridKey] = useState(0);

  const load = () => void getProgramme(name).then((r) => (isError(r) ? setError(r.error) : (setError(null), setP(r), setOnly(r.single_product ?? ""))));
  useEffect(load, [name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail?.doctype === "Fertilizer Programme") load(); };
    window.addEventListener(RECORD_CHANGED, on);
    return () => window.removeEventListener(RECORD_CHANGED, on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const step = async (key: StepKey, args: Parameters<typeof programmeStep>[2] = {}, done?: string) => {
    setBusy(key + (args.product ?? "") + (args.action ?? ""));
    const r = await programmeStep(name, key, args);
    setBusy(null);
    if (isError(r)) return toast.show(r.error, "error");
    if (r.deleted) {
      toast.show(`${r.deleted} deleted.`, "ok");
      return onGone();
    }
    setP(r);
    setGridKey((k) => k + 1);
    if (done) toast.show(done, "ok");
  };

  if (error) return <PageShell title={name} eyebrow="Programme"><p className="text-[13px] text-[var(--sd-data-red)]">{error}</p></PageShell>;
  if (!p) return <PageShell title={name} eyebrow="Programme"><RowsSkeleton rows={6} /></PageShell>;

  const a = p.actions;
  const draft = p.docstatus === 0;
  const edit = draft && p.can_write;
  const s = stateOf(p);
  const period = p.period_type === "Custom Period" ? `${p.start_month} to ${p.end_month}` : "full year";
  const scope = p.scope_type === "Section" ? `section ${p.scope_section}` : p.scope_type === "Block" ? `block ${p.scope_block}` : "the entire farm";

  return (
    <PageShell title={p.name} eyebrow={`${p.farm} · ${p.season}`}
      description={`${p.crop} for ${scope}, ${period}. Calendar ${p.production_calendar ?? "not set"}.`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-3.5 w-3.5" /> All programmes</Button>
          <Chip className={s.tone}>{s.label}</Chip>
          {p.lines > 0 && (
            <Button asChild variant="outline" size="sm"><a href={programmeExcelUrl(p.name)}><Download className="h-3.5 w-3.5" /> Excel</a></Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => openRecord("Fertilizer Programme", p.name)}><ExternalLink className="h-3.5 w-3.5" /> Full record</Button>
          {p.can_delete && (
            <Button type="button" variant="outline" size="sm" disabled={!!busy}
              onClick={() => { if (window.confirm(`Delete the draft ${p.name}?`)) void step("delete"); }}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
          )}
        </div>
      }>
      {p.leaf_warning && <p className="mb-3 rounded-md bg-[var(--sd-alert-warn)] px-3 py-2 text-[12.5px] text-[var(--sd-sev-high)]">{p.leaf_warning}</p>}
      {a.blocked && !draft && <p className="mb-3 text-[12.5px] text-[var(--sd-muted)]">{a.blocked}</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        {/* the steps */}
        <Card className="self-start">
          <CardHeader>
            <CardTitle>Build it</CardTitle>
            <CardDescription>{draft ? "Each step in order; rerun any of them while it is a draft." : "Built and sent to the field."}</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-3">
              {(a.steps ?? [
                { key: "pull_blocks", label: "Blocks", done: true, detail: `${p.blocks} blocks` },
                { key: "load_products", label: "Products", done: true, detail: `${p.products.length} products` },
                { key: "calculate", label: "Calculated", done: true, detail: `${p.lines} lines` },
              ]).map((st) => {
                const current = draft && a.next === st.key;
                return (
                  <li key={st.key} className={`rounded-md border px-3 py-2.5 ${current ? "border-[var(--sd-accent,var(--sd-line))] bg-[var(--sd-bg-soft)]" : "border-[var(--sd-line)]"}`}>
                    <div className="flex items-start gap-2">
                      {st.done ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sd-sev-moderate)]" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--sd-quiet)]" />}
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium">{st.label}</div>
                        <div className="text-[12px] text-[var(--sd-muted)]">{st.detail}</div>
                        {current && <div className="mt-1 text-[11.5px] text-[var(--sd-quiet)]">{STEP_HELP[st.key]}</div>}
                      </div>
                    </div>
                    {edit && st.key === "pull_blocks" && (
                      <Button type="button" size="sm" variant={current ? "default" : "outline"} className="mt-2" disabled={!!busy}
                        onClick={() => void step("pull_blocks", {}, "Blocks pulled from production.")}>{busy === "pull_blocks" ? "Pulling…" : st.done ? "Pull again" : "Pull blocks"}</Button>
                    )}
                    {edit && st.key === "load_products" && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {p.product_options.length > 1 && (
                          <FilterSelect label="Products" value={only} onChange={setOnly} options={p.product_options} allLabel="All products" />
                        )}
                        <Button type="button" size="sm" variant={current ? "default" : "outline"} disabled={!!busy || p.blocks === 0}
                          onClick={() => void step("load_products", { product: only || null }, "Products loaded.")}>{busy === "load_products" ? "Loading…" : st.done ? "Load again" : "Load products"}</Button>
                      </div>
                    )}
                    {edit && st.key === "calculate" && (
                      <Button type="button" size="sm" variant={current ? "default" : "outline"} className="mt-2" disabled={!!busy || a.next === "pull_blocks" || a.next === "load_products" || a.next === "choose_items"}
                        onClick={() => void step("calculate", {}, "Calculated.")}>{busy === "calculate" ? "Calculating…" : st.done ? "Calculate again" : "Calculate"}</Button>
                    )}
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>

        <div className="grid min-w-0 gap-4">
          {/* products and their items */}
          <Card>
            <CardHeader>
              <CardTitle>Products</CardTitle>
              <CardDescription>What the profile's rules call for, the store item each is drawn from, and whether the store has enough.</CardDescription>
            </CardHeader>
            <CardContent>
              {p.products.length === 0 ? (
                <p className="text-[13px] text-[var(--sd-muted)]">{p.blocks ? "Load the products to choose their items." : "Pull the blocks first."}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[34rem] text-[12.5px]">
                    <thead><tr><th className={TH}>Product</th><th className={TH}>Item</th><th className={`${TH} text-right`}>In store</th><th className={`${TH} text-right`}>Needed</th><th className={`${TH} text-right`}>Short</th></tr></thead>
                    <tbody>
                      {p.products.map((r) => (
                        <tr key={r.product} className="border-t border-[var(--sd-line)]">
                          <td className={TD}><span className="font-medium">{r.product}</span>{r.nutrient && <span className="ml-1 text-[var(--sd-quiet)]">{r.nutrient}</span>}</td>
                          <td className={TD}>
                            {edit ? (
                              <Button type="button" size="sm" variant={r.item ? "outline" : "default"} onClick={() => setChoosing(r.product)}>
                                {r.item ? (r.item_name || r.item) : "Choose item"}
                              </Button>
                            ) : (r.item_name || r.item || "—")}
                          </td>
                          <td className={`${TD} text-right tabular-nums`}>{num(r.available)} kg</td>
                          <td className={`${TD} text-right tabular-nums`}>{r.required ? `${num(r.required)} kg` : "—"}</td>
                          <td className={`${TD} text-right tabular-nums ${r.shortfall > 0 ? "font-medium text-[var(--sd-data-red)]" : ""}`}>{r.shortfall > 0 ? `${num(r.shortfall)} kg` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {p.lines > 0 && <Rates key={gridKey} programme={p} editable={edit} onSaved={(np) => { setP(np); toast.show("Rates saved.", "ok"); }} />}

          {/* sign-off and send */}
          {draft && (
            <Card>
              <CardHeader>
                <CardTitle>Sign off and send</CardTitle>
                <CardDescription>
                  {p.approval_required
                    ? "Each approver signs their own row; the programme then goes through review and approval before it reaches the field."
                    : "Each approver signs their own row; submitting then makes the block plans the field works from."}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3">
                {(a.sign_off?.rows ?? []).length === 0 ? (
                  <p className="text-[13px] text-[var(--sd-muted)]">No approvers are set: add them under Settings.</p>
                ) : (
                  <ul className="grid gap-2">
                    {a.sign_off!.rows.map((r) => (
                      <li key={r.approver} className="flex items-center justify-between gap-3 rounded-md border border-[var(--sd-line)] px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium">{r.title || r.approver}</div>
                          <div className="truncate text-[12px] text-[var(--sd-muted)]">{r.approver}{r.signed && r.signed_on ? ` · signed ${new Date(r.signed_on).toLocaleString()}` : ""}</div>
                        </div>
                        {r.mine ? (
                          <Button type="button" size="sm" variant={r.signed ? "outline" : "default"} disabled={!!busy}
                            onClick={() => void step("sign", { value: r.signed ? 0 : 1 }, r.signed ? "Sign-off withdrawn." : "Signed off.")}>{r.signed ? "Withdraw" : "Sign off"}</Button>
                        ) : (
                          <Chip className={r.signed ? TONE.ok : TONE.quiet}>{r.signed ? "Signed" : "Waiting"}</Chip>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!a.ready_to_send && <span className="mr-auto text-[12px] text-[var(--sd-quiet)]">{a.next ? "Finish the steps first." : "Waiting on sign-off."}</span>}
                  {p.transitions.length > 0
                    ? p.transitions.map((t) => (
                        <Button key={t} type="button" disabled={!!busy || !a.ready_to_send} onClick={() => void step("workflow", { action: t }, `${t}: done.`)}>{t}</Button>
                      ))
                    : !p.approval_required && p.can_submit && (
                        <Button type="button" disabled={!!busy || !a.ready_to_send}
                          onClick={() => { if (window.confirm("Submit this programme and send its block plans to the field?")) void step("submit", {}, "Submitted: the block plans are in the field."); }}>
                          {busy === "submit" ? "Submitting…" : "Submit to the field"}
                        </Button>
                      )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      {choosing && (
        <ChooseItem programme={p.name} product={choosing} onClose={() => setChoosing(null)}
          onPick={(item) => { const prod = choosing; setChoosing(null); void step("set_item", { product: prod, item }, `${prod}: item chosen.`); }} />
      )}
    </PageShell>
  );
}

// -- choosing a product's item ----------------------------------------------------------------------------

function ChooseItem({ programme, product, onClose, onPick }: { programme: string; product: string; onClose: () => void; onPick: (item: string) => void }) {
  const [c, setC] = useState<ProductChoices | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void productChoices(programme, product).then((r) => (isError(r) ? setError(r.error) : setC(r))), [programme, product]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Item for {product}</DialogTitle></DialogHeader>
        {error && <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>}
        {!c && !error && <RowsSkeleton rows={4} />}
        {c && (
          <>
            {c.rule && (
              <p className="text-[12.5px] text-[var(--sd-muted)]">
                The rule stays the same whichever item is drawn: {c.rule.nutrient} at {c.rule.rate_per_tonne} per tonne, {c.rule.product_nutrient_pct}% in the product,
                {" "}{c.rule.bag_weight_kg} kg bags{c.rule.apply_compost_netting ? ", net of compost" : ""}.
              </p>
            )}
            {c.options.length === 0 ? (
              <p className="text-[13px] text-[var(--sd-muted)]">No store item matches this product. Adjust its search terms under Fertiliser Products.</p>
            ) : (
              <ul className="grid gap-1.5">
                {c.options.map((o) => (
                  <li key={o.item_code}>
                    <button type="button" onClick={() => onPick(o.item_code)}
                      className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left hover:bg-[var(--sd-bg-soft)] ${o.item_code === c.current ? "border-[var(--sd-sev-moderate)]" : "border-[var(--sd-line)]"}`}>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-medium">{o.item_name}</span>
                        <span className="block text-[11.5px] text-[var(--sd-quiet)]">{o.item_code}{o.item_code === c.current ? " · chosen" : ""}</span>
                      </span>
                      <span className={`shrink-0 tabular-nums text-[12.5px] ${o.stock_qty > 0 ? "" : "text-[var(--sd-quiet)]"}`}>{num(o.stock_qty)} {o.stock_uom} in store</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// -- the rates by block ----------------------------------------------------------------------------------

function Rates({ programme, editable, onSaved }: { programme: Programme; editable: boolean; onSaved: (p: Programme) => void }) {
  const toast = useToast();
  const [g, setG] = useState<RateGrid | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => void rateGrid(programme.name).then((r) => (isError(r) ? toast.show(r.error, "error") : setG(r))), [programme.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = useMemo(() => Object.entries(edits).filter(([, v]) => v !== "" && !Number.isNaN(Number(v))), [edits]);
  const save = async () => {
    setSaving(true);
    const r = await saveRates(programme.name, changed.map(([k, v]) => {
      const [block, product] = k.split("\u0000");
      return { block, product, kg_per_ha: Number(v) };
    }));
    setSaving(false);
    if (isError(r)) return toast.show(r.error, "error");
    setEdits({});
    onSaved(r);
  };
  if (!g) return <Card><CardContent className="pt-4"><RowsSkeleton rows={4} /></CardContent></Card>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Kg per hectare by block</CardTitle>
        <CardDescription>
          The calculation's rate for each block and product over the season.{editable ? " Change a figure to round it; the block's months keep the calendar's split." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[34rem] text-[12.5px]">
            <thead className="sticky top-0 bg-[var(--sd-card)]">
              <tr>
                <th className={TH}>Block</th><th className={`${TH} text-right`}>Ha</th><th className={TH}>Tier</th>
                {g.products.map((x) => <th key={x.product} className={`${TH} text-right`}>{x.product_name}</th>)}
              </tr>
            </thead>
            <tbody>
              {g.sections.map((sec) => [
                <tr key={`s-${sec.section}`}><td colSpan={3 + g.products.length} className="pt-3 pb-1 text-[11.5px] font-medium text-[var(--sd-muted)]">{sec.section || "No section"}</td></tr>,
                ...sec.blocks.map((b) => (
                  <tr key={b.block} className="border-t border-[var(--sd-line)]">
                    <td className={`${TD} font-medium`}>{b.block}</td>
                    <td className={`${TD} text-right tabular-nums`}>{b.area_ha}</td>
                    <td className={TD}>{b.yield_tier ?? "—"}</td>
                    {g.products.map((x) => {
                      const rate = b.rates.find((r) => r.product === x.product)?.kg_per_ha ?? 0;
                      const k = `${b.block}\u0000${x.product}`;
                      return (
                        <td key={x.product} className={`${TD} text-right tabular-nums`}>
                          {editable ? (
                            <input aria-label={`${b.block} ${x.product_name} kg per ha`} inputMode="decimal"
                              className="w-20 rounded border border-[var(--sd-line)] bg-transparent px-1.5 py-0.5 text-right"
                              value={edits[k] ?? String(rate)} onChange={(e) => setEdits((m) => ({ ...m, [k]: e.target.value }))} />
                          ) : rate}
                        </td>
                      );
                    })}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
        {editable && changed.length > 0 && (
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setEdits({})}>Undo changes</Button>
            <Button type="button" size="sm" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : `Save ${changed.length} rate${changed.length === 1 ? "" : "s"}`}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
