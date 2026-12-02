import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Beaker, FlaskConical, Info, Plus, Search, Trash2 } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchPicker } from "@/components/ui/search-picker";
import { Figure, FigureRow } from "@/components/Figure";
import { Chip, TONE } from "@/components/StatusKit";
import { RowsSkeleton } from "@/components/Loading";
import { MoleculeViewer, type Placed } from "@/components/chem/MoleculeViewer";
import { ClashStage, compoundOnce } from "@/components/chem/ClashStage";
import { RigFigure } from "@/components/chem/RigFigure";
import {
  analyseMix, getCompound, listCompounds, lookupCompound, mixProducts,
  type Compound, type CompoundRow, type LineHit, type MixProductRow, type MixResult, type RuleHit, type TankOut,
} from "@/lib/chem";
import { buildTimeline } from "@/lib/mixsim";
import { useMixClock } from "@/components/chem/useMixClock";
import { isError } from "@/lib/frappe";
import { atomCounts, ELEMENT_NAMES, isFlat, type DrawStyle } from "@/lib/mol";
import { openRecord } from "@/lib/open-record";
import { cn } from "@/lib/utils";

type Tab = "compounds" | "mix";

/** The page's own query keys (?tab=mix&compound=urea), read from and written to the hash without a navigation. */
function hashQuery(): URLSearchParams {
  const h = window.location.hash;
  const i = h.indexOf("?");
  return new URLSearchParams(i < 0 ? "" : h.slice(i + 1));
}
function setHashQuery(patch: Record<string, string | null>) {
  const h = window.location.hash;
  const i = h.indexOf("?");
  const q = hashQuery();
  for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
  const s = q.toString();
  history.replaceState(null, "", `${i < 0 ? h : h.slice(0, i)}${s ? `?${s}` : ""}`);
}

export function Chemistry() {
  const [tab, setTab] = useState<Tab>(() => (hashQuery().get("tab") === "mix" ? "mix" : "compounds"));
  const pick = (t: string) => { setTab(t as Tab); setHashQuery({ tab: t === "mix" ? "mix" : null }); };
  return (
    <PageShell title="Chemistry" eyebrow="Crop Nutrition"
      description={tab === "compounds"
        ? "Every compound the fertilisers are made of, in 3D: what it is, what it releases in water, and which products carry it."
        : "Put products into the A and B stock tanks to see the ions each tank holds, which of them clash, and how to split the products so nothing settles out."}
      tabs={
        <Tabs value={tab} onValueChange={pick}>
          <TabsList>
            <TabsTrigger value="compounds"><FlaskConical /> Compounds</TabsTrigger>
            <TabsTrigger value="mix"><Beaker /> Mix lab</TabsTrigger>
          </TabsList>
        </Tabs>
      }>
      {tab === "compounds" ? <Compounds /> : <MixLab />}
    </PageShell>
  );
}

// -- compounds ------------------------------------------------------------------------------------------

const KIND_ORDER = ["Salt", "Acid", "Chelate", "Molecule", "Ion"];
const KIND_LABEL: Record<string, string> = { Salt: "Salts", Acid: "Acids", Chelate: "Chelates", Molecule: "Molecules", Ion: "Ions" };

function Compounds() {
  const [rows, setRows] = useState<CompoundRow[] | null>(null);
  const [lookupOn, setLookupOn] = useState(false);
  const [canWrite, setCanWrite] = useState(false);
  const [filter, setFilter] = useState("");
  const [name, setName] = useState<string | null>(() => hashQuery().get("compound"));
  const [doc, setDoc] = useState<Compound | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<DrawStyle>("stick");
  const [assembled, setAssembled] = useState(false);
  const [ionModels, setIonModels] = useState<Placed[] | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);

  const load = (select?: string) =>
    void listCompounds().then((r) => {
      if (isError(r)) return setError(r.error);
      setRows(r.rows);
      setLookupOn(r.lookup_enabled);
      setCanWrite(r.can_write);
      const first = r.rows.find((x) => x.kind === "Salt" && x.name.toLowerCase().includes("calcium nitrate")) ?? r.rows[0];
      setName((n) => select ?? n ?? first?.name ?? null);
    });
  useEffect(() => load(), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!name) return;
    setHashQuery({ compound: name });
    setDoc(null);
    void getCompound(name).then((r) => {
      if (isError(r)) return setError(r.error);
      setError(null);
      setDoc(r);
      // a salt PubChem only has flat: show its ions in 3D instead, by default
      setAssembled(!!r.sdf && isFlat(r.sdf) && r.ions.length > 1);
    });
  }, [name]);

  // the ions of a salt, each from its own (3D where PubChem has one) structure, set around the middle
  useEffect(() => {
    setIonModels(null);
    if (!doc || !doc.ions.length) return;
    let gone = false;
    void Promise.all(doc.ions.map((i) => compoundOnce(i.ion))).then((cs) => {
      if (gone) return;
      const copies: { sdf: string; charge: number }[] = [];
      doc.ions.forEach((ion, k) => {
        const sdf = cs[k]?.sdf;
        if (!sdf) return;
        for (let j = 0; j < Math.min(8, Math.max(1, Math.round(ion.moles_per_mole))); j++) copies.push({ sdf, charge: ion.charge });
      });
      // cations and anions alternate round a ring, as they would sit apart in water
      const cat = copies.filter((c) => c.charge > 0);
      const an = copies.filter((c) => c.charge <= 0);
      const ring: typeof copies = [];
      while (cat.length || an.length) { if (cat.length) ring.push(cat.shift()!); if (an.length) ring.push(an.shift()!); }
      const r = ring.length <= 1 ? 0 : 2.6 + ring.length * 0.55;
      setIonModels(ring.map((c, i) => {
        const a = (i / ring.length) * Math.PI * 2;
        // a ring facing the viewer, tipped back a little so it reads as depth when it turns
        return { sdf: c.sdf, at: [Math.cos(a) * r, Math.sin(a) * r * 0.8, Math.sin(a) * r * 0.45] as [number, number, number] };
      }));
    });
    return () => { gone = true; };
  }, [doc]);

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (rows ?? []).filter((r) => !f || `${r.name} ${r.display_formula ?? ""} ${r.formula ?? ""}`.toLowerCase().includes(f));
    return KIND_ORDER.map((k) => ({ kind: k, rows: list.filter((r) => (r.kind || "Salt") === k) })).filter((g) => g.rows.length);
  }, [rows, filter]);

  const doLookup = () => {
    if (!query.trim()) return;
    setBusy(true);
    void lookupCompound(query.trim()).then((r) => {
      setBusy(false);
      if (isError(r)) return setError(r.error);
      setQuery("");
      load(r.name);
      setName(r.name);
    });
  };

  const models: Placed[] = doc?.sdf ? (assembled && ionModels?.length ? ionModels : [{ sdf: doc.sdf, at: [0, 0, 0] }]) : [];
  const title = doc ? doc.display_formula || doc.formula || doc.name : "";
  const counts = atomCounts(doc?.sdf);
  const canAssemble = !!doc && doc.ions.length > 0 && !(doc.ions.length === 1 && doc.ions[0].ion === doc.name);

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      {/* the list: a picker on a phone, a list beside the viewer from lg up */}
      <Card className="min-w-0">
        <CardContent className="flex flex-col gap-3 pt-4">
          <label className="relative block">
            <span className="sr-only">Find a compound</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sd-quiet)]" />
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a compound" className="pl-8" />
          </label>
          <div className="lg:hidden">
            <SearchPicker label="Compound" value={name ?? ""} onChange={setName}
              options={(rows ?? []).map((r) => ({ value: r.name, label: `${r.display_formula ?? r.formula ?? ""}  ${r.name}` }))} />
          </div>
          {rows === null ? <RowsSkeleton rows={8} /> : (
            <nav aria-label="Compounds" className="hidden max-h-[34rem] overflow-y-auto pr-1 lg:block">
              {groups.map((g) => (
                <div key={g.kind} className="mb-3">
                  <h3 className="mb-1 text-[11px] font-medium text-[var(--sd-quiet)]">{KIND_LABEL[g.kind] ?? g.kind}</h3>
                  <ul>
                    {g.rows.map((r) => (
                      <li key={r.name}>
                        <button type="button" onClick={() => setName(r.name)} aria-current={r.name === name ? "true" : undefined}
                          className={cn("flex w-full items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--sd-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sd-accent)]",
                            r.name === name && "bg-[var(--sd-pistachio)] font-medium text-[var(--sd-ink)]")}>
                          <span className="truncate first-letter:uppercase">{r.name}</span>
                          <span className="shrink-0 text-[11.5px] text-[var(--sd-muted)]">{r.display_formula ?? r.formula}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          )}
          {lookupOn && canWrite && (
            <form className="flex flex-col gap-1.5 border-t border-[var(--sd-line)] pt-3" onSubmit={(e) => { e.preventDefault(); doLookup(); }}>
              <label htmlFor="chem-lookup" className="text-[12px] font-medium text-[var(--sd-text)]">Add from PubChem</label>
              <div className="flex gap-2">
                <Input id="chem-lookup" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or CID, e.g. calcium chloride" />
                <Button type="submit" size="sm" disabled={busy || !query.trim()}>{busy ? "Looking up…" : "Look up"}</Button>
              </div>
              <p className="text-[11.5px] text-[var(--sd-quiet)]">Only the name or CID is sent; the structure is kept here.</p>
            </form>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0">
        <CardContent className="flex flex-col gap-4 pt-4">
          {error && <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>}
          {!doc ? <RowsSkeleton rows={6} /> : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[28px] font-semibold leading-none tracking-[-0.03em] text-[var(--sd-ink)] md:text-[34px]">{title}</h2>
                  <p className="mt-1.5 text-[13px] text-[var(--sd-muted)] first-letter:uppercase">
                    {doc.name}{doc.kind ? ` · ${doc.kind.toLowerCase()}` : ""}{doc.iupac_name && doc.iupac_name !== doc.name ? ` · ${doc.iupac_name}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tabs value={style} onValueChange={(v) => setStyle(v as DrawStyle)}>
                    <TabsList aria-label="How atoms are drawn">
                      <TabsTrigger value="stick">Ball and stick</TabsTrigger>
                      <TabsTrigger value="sphere">Space filling</TabsTrigger>
                    </TabsList>
                  </Tabs>
                  {canAssemble && (
                    <Tabs value={assembled ? "ions" : "pubchem"} onValueChange={(v) => setAssembled(v === "ions")}>
                      <TabsList aria-label="What is shown">
                        <TabsTrigger value="pubchem">As a {doc.structure_dim === "3D" ? "molecule" : "formula unit"}</TabsTrigger>
                        <TabsTrigger value="ions">Its ions in water</TabsTrigger>
                      </TabsList>
                    </Tabs>
                  )}
                </div>
              </div>

              {doc.sdf ? (
                <MoleculeViewer models={models} style={style} className="h-[340px] md:h-[420px]"
                  label={`${title}: ${assembled ? "the ions it releases in water" : "its structure"}, ${counts.map(([e, n]) => `${n} ${ELEMENT_NAMES[e] ?? e}`).join(", ")}`} />
              ) : (
                <div className="grid h-[200px] place-items-center rounded-[var(--sd-radius-lg)] bg-[var(--sd-bg-soft)] p-6 text-center text-[13px] text-[var(--sd-muted)]">
                  No structure is kept for this compound yet.{doc.can_lookup ? " Look it up on PubChem from its record." : ""}
                </div>
              )}
              <p className="text-[12px] text-[var(--sd-quiet)]">
                {assembled
                  ? "Its ions as they sit apart in water, each drawn from its own PubChem structure (3D where PubChem has one)."
                  : doc.structure_dim === "2D"
                    ? "PubChem has no 3D conformer for this compound (salts and single ions have none), so this is its 2D drawing, turnable but flat."
                    : doc.structure_dim === "3D" ? "PubChem's 3D conformer." : ""}
                {" "}Drag to turn, scroll or pinch to zoom.
              </p>

              <FigureRow>
                <Figure label="Formula" value={doc.formula ?? "—"} />
                <Figure label="Molar mass" value={doc.molar_mass ? doc.molar_mass.toFixed(2) : "—"} unit="g/mol" />
                <Figure label="PubChem CID" value={doc.pubchem_cid ? String(doc.pubchem_cid) : "—"} />
                <Figure label="Charge" value={doc.charge ? `${doc.charge > 0 ? "+" : ""}${doc.charge}` : "0"} />
              </FigureRow>

              <div className="grid gap-4 md:grid-cols-2">
                <section aria-labelledby="ions-h" className="min-w-0">
                  <h3 id="ions-h" className="mb-1.5 text-[13px] font-semibold text-[var(--sd-ink)]">In water it releases</h3>
                  {doc.ions.length === 0 ? <p className="text-[12.5px] text-[var(--sd-quiet)]">Nothing listed (it does not dissolve, or nobody has said yet).</p> : (
                    <table className="w-full text-[12.5px]">
                      <thead><tr className="text-left text-[11px] text-[var(--sd-quiet)]"><th className="py-1 font-medium">Ion</th><th className="py-1 font-medium">Charge</th><th className="py-1 text-right font-medium">Per formula unit</th></tr></thead>
                      <tbody>
                        {doc.ions.map((i) => (
                          <tr key={i.ion} className="border-t border-[var(--sd-line)]">
                            <td className="py-1.5"><button type="button" className="underline-offset-2 hover:underline" onClick={() => setName(i.ion)}><span className="font-medium">{i.symbol}</span> <span className="text-[var(--sd-muted)]">{i.ion}</span></button></td>
                            <td className="py-1.5 tabular-nums">{i.charge > 0 ? `+${i.charge}` : i.charge}</td>
                            <td className="py-1.5 text-right tabular-nums">{i.moles_per_mole}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
                <section aria-labelledby="atoms-h" className="min-w-0">
                  <h3 id="atoms-h" className="mb-1.5 text-[13px] font-semibold text-[var(--sd-ink)]">Atoms in the drawing</h3>
                  <table className="w-full text-[12.5px]">
                    <thead><tr className="text-left text-[11px] text-[var(--sd-quiet)]"><th className="py-1 font-medium">Element</th><th className="py-1 text-right font-medium">Atoms</th></tr></thead>
                    <tbody>
                      {counts.map(([e, n]) => (
                        <tr key={e} className="border-t border-[var(--sd-line)]"><td className="py-1.5"><span className="font-medium">{e}</span> <span className="text-[var(--sd-muted)]">{ELEMENT_NAMES[e] ?? ""}</span></td><td className="py-1.5 text-right tabular-nums">{n}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </div>

              {doc.products.length > 0 && (
                <p className="text-[12.5px] text-[var(--sd-text)]">
                  <span className="font-medium text-[var(--sd-ink)]">In </span>
                  {doc.products.map((p, i) => (
                    <span key={p.product}>{i > 0 && ", "}
                      <button type="button" className="underline underline-offset-2" onClick={() => openRecord("Fertilizer Product", p.product)}>{p.product_name || p.product}</button>
                      <span className="text-[var(--sd-muted)]"> ({p.percent}%)</span>
                    </span>
                  ))}
                </p>
              )}
              {doc.notes && <p className="text-[12.5px] text-[var(--sd-muted)]">{doc.notes}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => openRecord("Chemical Compound", doc.name)}>Open the record</Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// -- the mix lab ------------------------------------------------------------------------------------------

interface Line { product: string; kg: string }
interface TankIn { volume_l: string; ph: string; lines: Line[] }
interface Lab { A: TankIn; B: TankIn; dilution: string }

const EMPTY_LAB: Lab = { A: { volume_l: "1000", ph: "", lines: [] }, B: { volume_l: "1000", ph: "", lines: [] }, dilution: "100" };
const STORE = "cnp.chem.mixlab";
function loadLab(): Lab {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...EMPTY_LAB, ...JSON.parse(raw) };
  } catch { /* private window, blocked storage: start empty */ }
  return EMPTY_LAB;
}
const SEV_TONE: Record<string, string> = { Severe: TONE.bad, Caution: TONE.warn, Info: TONE.quiet };

function MixLab() {
  const [products, setProducts] = useState<MixProductRow[] | null>(null);
  const [rules, setRules] = useState<{ rule: string; ion_a: string; ion_b: string; severity: string }[]>([]);
  const [lab, setLab] = useState<Lab>(loadLab);
  const [result, setResult] = useState<MixResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [asTable, setAsTable] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    void mixProducts().then((r) => {
      if (isError(r)) return setError(r.error);
      setProducts(r.rows);
      setRules(r.rules);
    });
  }, []);

  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify(lab)); } catch { /* not kept: fine */ }
    const n = ++seq.current;
    const t = window.setTimeout(() => {
      const tanks = (["A", "B"] as const).map((k) => ({
        tank: k, volume_l: Number(lab[k].volume_l) || 1000, ph: lab[k].ph === "" ? null : Number(lab[k].ph),
        lines: lab[k].lines.filter((l) => l.product && Number(l.kg) > 0).map((l) => ({ product: l.product, kg: Number(l.kg) })),
      }));
      void analyseMix(tanks, Number(lab.dilution) || 100).then((r) => {
        if (n !== seq.current) return;
        if (isError(r)) return setError(r.error);
        setError(null);
        setResult(r);
      });
    }, 250);
    return () => window.clearTimeout(t);
  }, [lab]);

  const hits = useMemo(() => (result?.tanks ?? []).flatMap((t) => t.rules.map((h) => ({ ...h, tank: t.tank as Scope }))), [result]);
  const lineHits = useMemo(() => (result?.field.rules ?? []).map((h) => ({ ...h, tank: "line" as Scope })), [result]);
  const real = hits.filter((h) => !h.conditional);
  // the 3D view follows the chosen warning; else the worst in a tank; else what meets in the line
  const shown: Shown | undefined =
    [...hits, ...lineHits].find((h) => `${h.tank}:${h.rule}` === focus) ?? real.find((h) => h.severity === "Severe") ?? real[0]
    ?? lineHits.find((h) => h.clashes) ?? lineHits.find((h) => !h.conditional && h.severity !== "Info");
  const productIons = useMemo(() => Object.fromEntries((products ?? []).map((p) => [p.key, p.ions])), [products]);
  const tl = useMemo(() => buildTimeline(result, productIons), [result, productIons]);
  const clock = useMixClock(tl);

  const setTank = (k: "A" | "B", patch: Partial<TankIn>) => setLab((l) => ({ ...l, [k]: { ...l[k], ...patch } }));
  const setLine = (k: "A" | "B", i: number, patch: Partial<Line>) =>
    setTank(k, { lines: lab[k].lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  /** An example from this site's own data: two products that bring the two ions of the first severe rule. */
  const example = () => {
    if (!products) return;
    for (const r of [...rules].sort((a, b) => (a.severity === "Severe" ? -1 : 1) - (b.severity === "Severe" ? -1 : 1))) {
      const pa = products.find((p) => p.ions.includes(r.ion_a));
      const pb = products.find((p) => p.ions.includes(r.ion_b) && p.key !== pa?.key);
      if (pa && pb) {
        const other = products.find((p) => p.mapped && p.key !== pa.key && p.key !== pb.key && !p.ions.includes(r.ion_a) && !p.ions.includes(r.ion_b));
        setLab({ ...EMPTY_LAB, A: { volume_l: "1000", ph: "", lines: [{ product: pa.key, kg: "25" }, { product: pb.key, kg: "12" }] },
          B: { volume_l: "1000", ph: "", lines: other ? [{ product: other.key, kg: "8" }] : [] } });
        setFocus(null);
        return;
      }
    }
  };

  const applySplit = () => {
    if (!result) return;
    const all = [...lab.A.lines, ...lab.B.lines];
    const to = (k: "A" | "B") => all.filter((l) => result.split[k].includes(l.product));
    const loose = all.filter((l) => !result.split.A.includes(l.product) && !result.split.B.includes(l.product));
    setLab((l) => ({ ...l, A: { ...l.A, lines: [...to("A"), ...loose.filter((x) => lab.A.lines.includes(x))] },
      B: { ...l.B, lines: [...to("B"), ...loose.filter((x) => lab.B.lines.includes(x))] } }));
    setFocus(null);
  };

  const options = (products ?? []).map((p) => ({ value: p.key, label: p.mapped ? p.label : `${p.label} (no composition yet)` }));
  const tankOut = (k: "A" | "B") => result?.tanks.find((t) => t.tank === k);
  const clashIons = (t?: TankOut) => new Set((t?.rules ?? []).filter((h) => !h.conditional && h.severity !== "Info").flatMap((h) => [h.ion_a, h.ion_b ?? ""]));

  return (
    <div className="flex min-w-0 flex-col gap-5 lg:flex-row lg:items-start">
      {/* the mixing controls */}
      <div className="flex min-w-0 flex-col gap-4 lg:w-[min(440px,40%)] lg:shrink-0">
        {error && <p className="text-[13px] text-[var(--sd-data-red)]">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={example} disabled={!products}>Try a clash</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setLab(EMPTY_LAB); setFocus(null); }}>Empty both tanks</Button>
          <label className="ml-auto flex items-center gap-2 text-[12.5px] text-[var(--sd-text)]">
            Injected at 1 :
            <Input type="number" min={1} inputMode="numeric" value={lab.dilution} onChange={(e) => setLab((l) => ({ ...l, dilution: e.target.value }))}
              className="h-8 w-20" aria-label="Injection ratio: one part stock in this many parts water" />
          </label>
        </div>

        {(["A", "B"] as const).map((k) => {
          const t = tankOut(k);
          const bad = (t?.rules ?? []).some((h) => !h.conditional && h.severity === "Severe");
          return (
            <Card key={k} className={cn("min-w-0", bad && "ring-1 ring-[var(--sd-data-red)]/40")}>
              <CardContent className="flex flex-col gap-3 pt-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--sd-ink)]">Tank {k}</h2>
                  {t && <span className="text-[12px] tabular-nums text-[var(--sd-muted)]">{t.kg_total.toLocaleString(undefined, { maximumFractionDigits: 1 })} kg · {((t.kg_total * 1000) / (t.volume_l || 1)).toFixed(1)} g/L</span>}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[11.5px] text-[var(--sd-muted)]">Volume (L)
                    <Input type="number" min={1} value={lab[k].volume_l} onChange={(e) => setTank(k, { volume_l: e.target.value })} className="h-8" />
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] text-[var(--sd-muted)]">pH (optional)
                    <Input type="number" min={0} max={14} step={0.1} value={lab[k].ph} onChange={(e) => setTank(k, { ph: e.target.value })} className="h-8" placeholder="not measured" />
                  </label>
                </div>
                <ul className="flex flex-col gap-2" aria-label={`Products in tank ${k}`}>
                  {lab[k].lines.map((l, i) => (
                    <li key={i} className="grid grid-cols-[minmax(0,1fr)_5rem_2rem] items-center gap-2">
                      <SearchPicker label={`Product ${i + 1} in tank ${k}`} value={l.product} onChange={(v) => setLine(k, i, { product: v })} options={options} placeholder="Choose a product" />
                      <Input type="number" min={0} step={0.5} value={l.kg} aria-label={`Kg of product ${i + 1} in tank ${k}`} onChange={(e) => setLine(k, i, { kg: e.target.value })} className="h-9" placeholder="kg" />
                      <button type="button" aria-label={`Remove product ${i + 1} from tank ${k}`} onClick={() => setTank(k, { lines: lab[k].lines.filter((_, j) => j !== i) })}
                        className="grid h-8 w-8 place-items-center rounded-full text-[var(--sd-quiet)] hover:bg-[var(--sd-bg-soft)] hover:text-[var(--sd-ink)]">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <Button type="button" size="sm" variant="ghost" className="self-start" onClick={() => setTank(k, { lines: [...lab[k].lines, { product: "", kg: "10" }] })}>
                  <Plus className="h-3.5 w-3.5" /> Add a product
                </Button>
                {t && t.rules.length > 0 && (
                  <ul className="flex flex-col gap-1.5" aria-label={`Warnings for tank ${k}`}>
                    {t.rules.map((h) => <WarningRow key={h.rule} h={h} scope={k} on={shown?.rule === h.rule && shown.tank === k} pick={setFocus} />)}
                  </ul>
                )}
              </CardContent>
            </Card>
          );
        })}

        {result && result.unmapped.length > 0 && (
          <p className="text-[12.5px] text-[var(--sd-muted)]">
            No composition yet for {result.unmapped.join(", ")}: give it its compounds on the product (Fertiliser Products) to count its ions.
          </p>
        )}

        {result && result.split.moves.length > 0 && (
          <div className="rounded-[var(--sd-radius-lg)] bg-[var(--sd-bg-soft)] p-3 shadow-[var(--sd-shadow-inset)]">
            <p className="flex items-center gap-2 text-[13px] font-medium text-[var(--sd-ink)]"><ArrowRightLeft className="h-3.5 w-3.5" /> A split with {result.split.clashes_after === 0 ? "no clashes" : `${result.split.clashes_after} clash${result.split.clashes_after === 1 ? "" : "es"}`}</p>
            <ul className="mt-1 list-disc pl-5 text-[12.5px] text-[var(--sd-text)]">
              {result.split.moves.map((m) => <li key={m.product}>Move {m.label} to tank {m.to}</li>)}
            </ul>
            <Button type="button" size="sm" className="mt-2" onClick={applySplit}>Move them</Button>
          </div>
        )}
        {result && result.split.remaining.length > 0 && real.length > 0 && (
          <p className="text-[12px] text-[var(--sd-muted)]">A split cannot fix: {result.split.remaining.join(", ")} (a pH condition, or a product that clashes with itself).</p>
        )}

        {shown && (
          <Card className="min-w-0">
            <CardContent className="flex flex-col gap-2 pt-4 text-[12.5px]">
              <h2 className="text-[15px] font-semibold text-[var(--sd-ink)]">
                {shown.rule} {shown.tank === "line" ? "in the line" : `in tank ${shown.tank}`}
              </h2>
              <p className="text-[var(--sd-text)]">{shown.effect}</p>
              {"clashes" in shown && (
                <p className="text-[var(--sd-text)]">
                  In the line {shown.symbol_a} is at {shown.mmol_a.toFixed(2)} and {shown.symbol_b} at {shown.mmol_b.toFixed(2)} mmol/L:
                  {" "}{shown.ion_product.toFixed(2)} mmol²/L² against a limit of {shown.limit ?? "none"}, so they {shown.clashes ? "still precipitate" : "stay dissolved"}.
                </p>
              )}
              {shown.advice && <p className="text-[var(--sd-text)]"><span className="font-medium text-[var(--sd-ink)]">What to do: </span>{shown.advice}</p>}
              {"products_a" in shown && (
                <p className="text-[var(--sd-muted)]">
                  {shown.symbol_a} comes from {labelsOf(result, shown.products_a)}{shown.symbol_b ? `; ${shown.symbol_b} from ${labelsOf(result, shown.products_b)}` : ""}.
                </p>
              )}
              <p className="text-[var(--sd-quiet)]">
                {"clashes" in shown && !shown.clashes
                  ? "The 3D view beside the rig follows the run: once injected, the two ions come near in the line and stay apart."
                  : "The 3D view beside the rig follows the run: the ions meet and the solid forms when the timeline reaches this rule."}
              </p>
            </CardContent>
          </Card>
        )}

        {lineHits.length > 0 && (
          <Card className="min-w-0">
            <CardContent className="flex flex-col gap-2 pt-4">
              <h2 className="text-[15px] font-semibold text-[var(--sd-ink)]">Where the stocks meet, diluted 1:{result?.field.dilution}</h2>
              <ul className="flex flex-col gap-1.5" aria-label="Pairs that meet in the water line">
                {lineHits.map((h) => <WarningRow key={h.rule} h={h} scope="line" on={shown?.rule === h.rule && shown.tank === "line"} pick={setFocus} />)}
              </ul>
            </CardContent>
          </Card>
        )}

        <Card className="min-w-0">
          <CardContent className="flex flex-col gap-3 pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[var(--sd-ink)]">Ions in each stock tank</h2>
              <button type="button" className="text-[12px] text-[var(--sd-muted)] underline underline-offset-2" onClick={() => setAsTable((v) => !v)}>
                {asTable ? "Show as bars" : "Show as table"}
              </button>
            </div>
            {result && (
              <FigureRow>
                <Figure label="EC at the dripper" value={result.field.ions.length ? result.field.ec_ms.toFixed(2) : "—"} unit="mS/cm" hint="estimate, from cations" />
                <Figure label="Clashing pairs" value={String(result.split.clashes_now)} hint={result.split.clashes_now ? "in the same tank" : "none in a tank"} />
              </FigureRow>
            )}
            {(["A", "B"] as const).map((k) => (
              <IonBars key={k} tank={k} t={tankOut(k)} clash={clashIons(tankOut(k))} asTable={asTable} />
            ))}
          </CardContent>
        </Card>
      </div>

      {/* the mixer: the rig running the mix, and the clash it shows in 3D, kept in view while the mix is edited */}
      <div className="flex min-w-0 flex-1 flex-col gap-4 lg:sticky lg:top-3">
        <RigFigure result={result} dilution={Number(lab.dilution) || 100} tl={tl} clock={clock}
          aside={shown ? (
            <section className="flex min-w-0 flex-col gap-1.5" aria-label="The clash in 3D">
              <h2 className="text-[13px] font-semibold text-[var(--sd-ink)]">
                {shown.rule} {shown.tank === "line" ? "in the line" : `in tank ${shown.tank}`}
              </h2>
              <ClashStage key={`${shown.tank}:${shown.rule}`} hit={shown} compact sync={{ tl, scope: shown.tank, subscribe: clock.subscribe }} />
            </section>
          ) : undefined} />
      </div>
    </div>
  );
}

type Scope = "A" | "B" | "line";
type Shown = (RuleHit & { tank: Scope }) | (LineHit & { tank: Scope });

/** One warning: the pair, its severity and effect; choosing it shows it in 3D. */
function WarningRow({ h, scope, on, pick }: { h: RuleHit | LineHit; scope: Scope; on: boolean; pick: (key: string) => void }) {
  const line = "clashes" in h;
  const quiet = h.conditional || (line && !h.clashes);
  return (
    <li>
      <button type="button" onClick={() => pick(`${scope}:${h.rule}`)} aria-pressed={on}
        className={cn("flex w-full items-start gap-2 rounded-[var(--sd-radius)] px-2.5 py-2 text-left text-[12.5px] hover:bg-[var(--sd-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sd-accent)]",
          on && "bg-[var(--sd-bg-soft)]", h.conditional && "opacity-75")}>
        {h.severity === "Info" || quiet ? <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sd-quiet)]" />
          : <AlertTriangle className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", h.severity === "Severe" ? "text-[var(--sd-data-red)]" : "text-[var(--sd-sev-high)]")} />}
        <span className="min-w-0">
          <span className="font-medium text-[var(--sd-ink)]">{h.symbol_a}{h.symbol_b ? ` with ${h.symbol_b}` : ""}</span>{" "}
          <Chip className={line && !h.clashes ? TONE.quiet : SEV_TONE[h.severity]}>
            {line ? (h.clashes ? `${h.severity}, still clashes diluted` : "Fine diluted") : h.conditional ? `${h.severity}, ${h.ph_note}` : h.severity}
          </Chip>
          <span className="block text-[var(--sd-muted)]">{line && !h.clashes ? `${h.ion_product.toFixed(2)} mmol²/L², under the ${h.limit ?? "—"} limit` : h.effect}</span>
        </span>
      </button>
    </li>
  );
}

function labelsOf(result: MixResult | null, keys: string[]): string {
  const m = new Map((result?.products ?? []).map((p) => [p.key, p.label]));
  return keys.map((k) => m.get(k) ?? k).join(", ");
}

/** One tank's ions as bars of mmol/L (one series, so no legend: the heading names it), or as a table. */
function IonBars({ tank, t, clash, asTable }: { tank: string; t?: TankOut; clash: Set<string>; asTable: boolean }) {
  const ions = t?.ions ?? [];
  const max = Math.max(1, ...ions.map((i) => i.mmol_l));
  return (
    <section aria-label={`Tank ${tank} ions`} className="min-w-0">
      <h3 className="mb-1 text-[12px] font-medium text-[var(--sd-muted)]">Tank {tank}, mmol per litre of stock</h3>
      {ions.length === 0 ? <p className="text-[12px] text-[var(--sd-quiet)]">Empty.</p> : asTable ? (
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11px] text-[var(--sd-quiet)]"><th className="py-1 font-medium">Ion</th><th className="py-1 text-right font-medium">mmol/L</th><th className="py-1 text-right font-medium">meq/L</th><th className="py-1 text-right font-medium">g/L</th><th className="py-1 font-medium"><span className="sr-only">Clash</span></th></tr></thead>
          <tbody>
            {ions.map((i) => (
              <tr key={i.ion} className="border-t border-[var(--sd-line)]">
                <td className="py-1.5"><span className="font-medium">{i.symbol}</span> <span className="text-[var(--sd-muted)]">{i.ion}</span></td>
                <td className="py-1.5 text-right tabular-nums">{i.mmol_l.toFixed(1)}</td>
                <td className="py-1.5 text-right tabular-nums">{i.meq_l.toFixed(1)}</td>
                <td className="py-1.5 text-right tabular-nums">{i.g_l.toFixed(2)}</td>
                <td className="py-1.5 pl-2 text-[11.5px] text-[var(--sd-data-red)]">{clash.has(i.ion) ? "clashes" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <ul className="flex flex-col gap-1">
          {ions.map((i) => (
            <li key={i.ion} className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 text-[12px]"
              title={`${i.symbol} ${i.ion}: ${i.mmol_l.toFixed(1)} mmol/L, ${i.meq_l.toFixed(1)} meq/L, ${i.g_l.toFixed(2)} g/L`}>
              <span className="truncate font-medium text-[var(--sd-ink)]">{i.symbol}</span>
              <span className="relative h-3">
                <span className="absolute inset-y-0 left-0 rounded-r-[4px]" style={{ width: `${Math.max(1.5, (i.mmol_l / max) * 100)}%`, background: i.charge > 0 ? "var(--sd-series-1)" : "var(--sd-series-3)" }} />
              </span>
              <span className="flex items-center justify-end gap-1 tabular-nums text-[var(--sd-text)]">
                {clash.has(i.ion) && <AlertTriangle aria-label="clashes" className="h-3 w-3 text-[var(--sd-data-red)]" />}
                {i.mmol_l < 10 ? i.mmol_l.toFixed(1) : Math.round(i.mmol_l)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!asTable && ions.length > 0 && (
        <p className="mt-1 flex gap-3 text-[11px] text-[var(--sd-quiet)]">
          <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-2 w-3 rounded-sm bg-[var(--sd-series-1)]" />cations</span>
          <span className="inline-flex items-center gap-1"><span aria-hidden className="inline-block h-2 w-3 rounded-sm bg-[var(--sd-series-3)]" />anions</span>
        </p>
      )}
    </section>
  );
}
