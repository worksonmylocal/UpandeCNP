import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { PageShell } from "@/components/PageShell";
import { SearchInput } from "@/components/SearchInput";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { LeafEmpty } from "@/components/LeafArt";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isError, listRecords, type Row } from "@/lib/api";
import { openRecord, RECORD_CHANGED } from "@/lib/open-record";
import type { Col, RecordsPageDef } from "@/lib/pages";

const DOCSTATUS: Record<number, string> = { 0: "Draft", 1: "Submitted", 2: "Cancelled" };

function cell(c: Col, v: Row[string]) {
  if (v === null || v === undefined || v === "") return "—";
  switch (c.kind) {
    case "kg": return `${Math.round(Number(v)).toLocaleString()} kg`;
    case "money": return Math.round(Number(v)).toLocaleString();
    case "number": return Number(v).toLocaleString();
    case "ha": return Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 });
    case "pct": return `${Math.round(Number(v))}%`;
    case "date": return new Date(String(v)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    case "check": return Number(v) ? "Yes" : "No";
    case "status": {
      const t = c.field === "docstatus" ? DOCSTATUS[Number(v)] ?? String(v) : String(v);
      return <span className="rounded-full bg-[var(--sd-card)] px-2 py-0.5 text-[11.5px] font-medium">{t}</span>;
    }
    default: return String(v);
  }
}

const NUMERIC = ["kg", "money", "number", "pct", "ha"];
const PROD = "bg-[var(--sd-bg-soft)]";

/** One record type's page: search it, filter it by farm, open any row (or a new one) in the app's own modal. */
export function RecordsPage({ def, farm, intro }: { def: RecordsPageDef; farm: string | null; intro?: React.ReactNode }) {
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(50);
  const load = () => {
    setLoading(true);
    void listRecords(def.doctype, def.byFarm ? farm : null, search, 0, limit).then((r) => {
      setLoading(false);
      if (isError(r)) return setError(r.error);
      setError(null);
      setRows(r.rows);
      setTotal(r.total);
      setCanCreate(r.can_create);
    });
  };
  const open = (name: string) => {
    if (def.openInDesk) window.open(`/app/${def.doctype.toLowerCase().replace(/ /g, "-")}/${encodeURIComponent(name)}`, "_blank", "noopener");
    else openRecord(def.doctype, name);
  };
  const hasProduction = def.columns.some((c) => c.production);
  useEffect(load, [def.doctype, farm, search, limit]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail?.doctype === def.doctype) load(); };
    window.addEventListener(RECORD_CHANGED, on);
    return () => window.removeEventListener(RECORD_CHANGED, on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell title={def.title} eyebrow={def.byFarm && farm ? farm : "Crop Nutrition"} description={def.description}
      actions={
        <div className="flex items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder={`Search ${def.title.toLowerCase()}`} />
          <RefreshButton onClick={load} loading={loading} label={def.title.toLowerCase()} />
          {def.create && canCreate && (
            <Button type="button" size="sm" onClick={() => openRecord(def.doctype, "new")}><Plus className="h-3.5 w-3.5" /> {def.create}</Button>
          )}
        </div>
      }>
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      {intro}
      <Card>
        <CardContent className="pt-4">
          {rows === null ? <RowsSkeleton rows={6} /> : rows.length === 0 ? (
            search ? <p className="py-6 text-center text-[13px] text-[var(--sd-muted)]">Nothing matches this search.</p> : (
              <LeafEmpty title={`No ${def.title.toLowerCase()} yet.`}>
                {def.create && canCreate ? `Start with ${def.create}.` : def.description}
              </LeafEmpty>
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-[12.5px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                    {def.columns.map((c) => <th key={c.field} title={c.production ? "From production" : undefined}
                      className={`py-1.5 pr-3 font-medium ${c.production ? `${PROD} pl-2` : ""} ${NUMERIC.includes(c.kind ?? "") ? "text-right" : ""}`}>{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={String(r.name)} className="cursor-pointer border-t border-[var(--sd-line)] hover:bg-[var(--sd-card)]"
                      onClick={() => open(String(r.name))} tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter") open(String(r.name)); }}>
                      {def.columns.map((c, i) => (
                        <td key={c.field} className={`py-2 pr-3 ${c.production ? `${PROD} pl-2 text-[var(--sd-muted)]` : ""} ${i === 0 ? "font-medium text-[var(--sd-ink)]" : ""} ${NUMERIC.includes(c.kind ?? "") ? "text-right tabular-nums" : ""}`}>{cell(c, r[c.field])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hasProduction && rows && rows.length > 0 && (
            <p className="mt-3 text-[11.5px] text-[var(--sd-quiet)]">
              <span className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle ${PROD}`} />
              Shaded columns are production's: where the block stands today (its section, the variety growing, area, plants, crop stage and week).
            </p>
          )}
          {rows && total > rows.length && (
            <div className="mt-3 flex items-center justify-between text-[12px] text-[var(--sd-muted)]">
              <span>{rows.length} of {total}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setLimit((l) => l + 100)}>Show more</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}
