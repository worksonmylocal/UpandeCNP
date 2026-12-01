import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Pencil } from "lucide-react";
import { Bar } from "@/components/Loading";
import { useToast } from "@/components/Toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { announceChanged, closeRecord, withOpen } from "@/lib/open-record";
import {
  applyWorkflow, deskUrl, getRecord, runOperation, saveDoc,
  type Doc, type FieldMeta, type Operation, type RecordPayload,
} from "@/lib/record-api";
import { ChildTable } from "./ChildTable";
import { configFor, PLANNING_OPERATIONS } from "./configs";
import { FieldInput, FieldValue } from "./fields";
import { OperationDialog } from "./OperationDialog";
import { Related } from "./Related";
import {
  buildLayout, fieldEditable, fieldRequired, fieldVisible, hasValue, isValueField, labelOf, sectionVisible, tabVisible, titleOf,
  type Section, type VisibilityOpts,
} from "./layout";

const COLS: Record<number, string> = { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" };

type Chunk = { kind: "grid"; columns: FieldMeta[][] } | { kind: "table"; field: FieldMeta };

function chunksOf(s: Section, show: (f: FieldMeta) => boolean, replace: Record<string, string[]>, tables: RecordPayload["meta"]["tables"], byName: Map<string, FieldMeta>): Chunk[] {
  const out: Chunk[] = [];
  let cols: FieldMeta[][] = [[]];
  const flush = () => {
    const filled = cols.filter((c) => c.length);
    if (filled.length) out.push({ kind: "grid", columns: filled });
    cols = [[]];
  };
  for (const f of s.fields) {
    if (f.fieldtype === "Column Break") {
      cols.push([]);
    } else if (f.fieldtype === "Table") {
      if (show(f)) {
        flush();
        out.push({ kind: "table", field: f });
      }
    } else if (f.fieldtype === "HTML" && replace[f.fieldname]) {
      flush();
      for (const t of replace[f.fieldname]) {
        const tf = byName.get(t);
        if (tf && tables[t]) out.push({ kind: "table", field: tf });
      }
    } else if (isValueField(f) && show(f)) {
      cols[cols.length - 1].push(f);
    }
  }
  flush();
  return out;
}

function Badges({ p, cfg }: { p: RecordPayload; cfg: ReturnType<typeof configFor> }) {
  const labels: string[] = [];
  const add = (v: unknown) => {
    const l = String(v).trim();
    if (l && !labels.some((x) => x.toLowerCase() === l.toLowerCase())) labels.push(l);
  };
  for (const k of cfg.statusFields ?? []) if (hasValue(p.doc[k])) add(p.doc[k]);
  if (p.workflow?.state) add(p.workflow.state);
  if (p.meta.is_submittable) labels.push(p.doc.docstatus === 1 ? "Submitted" : p.doc.docstatus === 2 ? "Cancelled" : "Draft");
  if (p.doc.is_current) labels.push("Current");
  return (
    <>
      {labels.map((l) => (
        <Badge key={l} variant="secondary" data-testid="record-status">{l}</Badge>
      ))}
    </>
  );
}

/** The short Details view of a record owned by crop material planning, with the way to it. */
function Summary({ p, cfg, cropKey }: { p: RecordPayload; cfg: ReturnType<typeof configFor>; cropKey: string }) {
  const fields = (cfg.summary ?? []).map((k) => p.meta.fields.find((f) => f.fieldname === k)).filter((f): f is FieldMeta => !!f && hasValue(p.doc[f.fieldname]));
  const target = cfg.planning?.(p.doc) ?? "";
  return (
    <div className="grid gap-4" data-testid="record-summary">
      <section className="grid gap-3">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-[var(--sd-quiet)]">Details</h3>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {fields.map((f) => (
            <div key={f.fieldname} className="grid gap-1" data-field={f.fieldname}>
              <dt className="text-[12px] font-medium text-[var(--sd-muted)]">{labelOf(f)}</dt>
              <dd className="text-[13.5px] text-[var(--sd-ink)]"><FieldValue field={f} value={p.doc[f.fieldname]} titles={p.titles} /></dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="text-[12.5px] text-[var(--sd-muted)]">The growing cycle, plant and materials planning, grades and losses of this protocol are kept in Crop Material Planning.</p>
      {target && (
        <a
          className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-[var(--sd-ink)] hover:underline"
          href={`/planning_app#/${cropKey}/protocols?open=${encodeURIComponent(`Crop Protocol/${target}`).replace(/%2F/g, "/")}`}
        >
          <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Open in Crop Material Planning
        </a>
      )}
    </div>
  );
}

export function RecordModal({ doctype, name }: { doctype: string; name: string }) {
  const toast = useToast();
  const cfg = configFor(doctype);
  const [payload, setPayload] = useState<RecordPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Doc | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<string>("");
  const [op, setOp] = useState<Operation | null>(null);
  const [opBusy, setOpBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await getRecord(doctype, name);
    if (!r.ok) {
      setError(r.error);
      return null;
    }
    setError(null);
    setPayload(r.data);
    if (r.data.is_new) {
      // a new record opens straight into editing
      setDraft(structuredClone(r.data.doc));
      setEditing(true);
    }
    return r.data;
  }, [doctype, name]);

  useEffect(() => {
    setPayload(null);
    setError(null);
    setEditing(false);
    void load();
  }, [load]);

  const doc = (editing && draft ? draft : payload?.doc) ?? ({} as Doc);
  const dirty = editing && !!draft && !!payload && JSON.stringify(draft) !== JSON.stringify(payload.doc);

  const vis: VisibilityOpts = useMemo(() => ({ forceShow: new Set(cfg.forceShow ?? []), hide: new Set(cfg.hide ?? []) }), [cfg]);
  const tabs = useMemo(() => (payload ? buildLayout(payload.meta.fields, cfg.firstTab) : []), [payload, cfg.firstTab]);
  const byName = useMemo(() => new Map((payload?.meta.fields ?? []).map((f) => [f.fieldname, f])), [payload]);

  const canEdit = !!payload && !cfg.summary && payload.perms.write && (doc.docstatus ?? 0) === 0 && (cfg.canEdit ? cfg.canEdit(payload.doc) : true);
  const showField = useCallback(
    (f: FieldMeta) => fieldVisible(f, doc, vis) && (editing || f.fieldtype === "Table" || hasValue(doc[f.fieldname])),
    [doc, vis, editing],
  );

  const shownTabs = useMemo(() => {
    if (!payload || cfg.summary) return [];
    return tabs
      .filter((t) => tabVisible(t, doc, vis))
      .map((t) => ({
        tab: t,
        sections: t.sections
          .filter((s) => sectionVisible(s, doc, vis))
          .map((s) => ({ s, chunks: chunksOf(s, showField, cfg.replace ?? {}, payload.meta.tables, byName) }))
          .filter((x) => x.chunks.length),
      }))
      .filter((t) => t.sections.length);
  }, [payload, tabs, doc, vis, showField, cfg.replace, cfg.summary, byName]);

  const hasRelated = !!payload && !cfg.summary && Object.keys(payload.related).length > 0;
  const relatedLabel = doctype === "Block" ? "Cycles & Plantings" : "Related";
  const tabIds = [...shownTabs.map((t) => t.tab.key), ...(hasRelated ? ["__related"] : [])];
  const activeTab = tabIds.includes(tab) ? tab : tabIds[0] ?? "";

  function setField(fieldname: string, value: unknown) {
    setDraft((d) => ({ ...(d ?? payload!.doc), [fieldname]: value }));
  }

  function startEdit() {
    setDraft(structuredClone(payload!.doc));
    setEditing(true);
  }
  function cancelEdit() {
    setEditing(false);
    setDraft(null);
  }

  async function save() {
    if (!draft || !payload) return;
    const missing = payload.meta.fields.filter((f) => isValueField(f) && f.fieldtype !== "Table" && fieldVisible(f, draft, vis) && fieldRequired(f, draft) && !hasValue(draft[f.fieldname]) && fieldEditable(f, draft));
    if (missing.length) {
      toast(`Fill in ${missing.map(labelOf).join(", ")} first.`, "warn");
      return;
    }
    setSaving(true);
    const r = await saveDoc(draft);
    setSaving(false);
    if (!r.ok) {
      toast(r.error, "error");
      return;
    }
    if (payload.is_new) {
      // first save of a new record: carry on in the record it became
      const saved = String((r.data as Doc).name ?? "");
      toast(`Created ${saved}.`);
      setEditing(false);
      setDraft(null);
      announceChanged(doctype, saved);
      window.history.replaceState(window.history.state, "", withOpen(window.location.hash, { doctype, name: saved }));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      return;
    }
    toast(`Saved ${payload.name}.`);
    setEditing(false);
    setDraft(null);
    await load();
    announceChanged(doctype, name);
  }

  async function runOp(o: Operation, values: Record<string, unknown>) {
    setOpBusy(true);
    const r = await runOperation(doctype, name, o.key, values);
    setOpBusy(false);
    if (!r.ok) {
      toast(r.error, "error");
      return;
    }
    setOp(null);
    toast(r.data.message || `${o.label}: done.`);
    await load();
    announceChanged(doctype, name);
  }

  async function transition(action: string) {
    setOpBusy(true);
    const r = await applyWorkflow(doctype, name, action);
    setOpBusy(false);
    if (!r.ok) {
      toast(r.error, "error");
      return;
    }
    toast(`${action}: done.`);
    await load();
    announceChanged(doctype, name);
  }

  function requestClose() {
    if (dirty && !window.confirm("Discard your changes?")) return;
    closeRecord();
  }

  const titleField = payload?.meta.title_field;
  const tf = titleField ? byName.get(titleField) : undefined;
  const title = payload
    ? (tf?.fieldtype === "Link" ? titleOf(payload.titles, tf.options, payload.doc[tf.fieldname]) : String(payload.doc[titleField ?? ""] ?? "")) || payload.name
    : name;
  const headline = payload ? (cfg.headline?.(payload.doc) ?? []).filter((k) => byName.has(k) && hasValue(payload.doc[k])) : [];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <DialogContent
        aria-describedby={undefined}
        className="h-[min(90vh,52rem)] max-w-5xl grid-rows-[auto_1fr_auto] gap-0 overflow-hidden p-0"
        data-testid="record-modal"
      >
        <DialogHeader className="gap-2 border-b border-[var(--sd-line)] px-6 pb-4 pt-5 pr-12">
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--sd-quiet)]">{doctype}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <DialogTitle className="text-[20px] leading-tight">{title}</DialogTitle>
            {payload && <Badges p={payload} cfg={cfg} />}
          </div>
          <DialogDescription className="sr-only">{doctype} {name}</DialogDescription>
          {payload && !editing && (
            <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="record-actions">
              {canEdit && (
                <Button size="sm" variant="outline" onClick={startEdit}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
              )}
              {!cfg.summary && payload.workflow?.transitions.map((t) => (
                <Button key={t.action} size="sm" variant={/reject|revise|cancel/i.test(t.action) ? "outline" : "default"} disabled={opBusy} onClick={() => void transition(t.action)} title={`Moves it to ${t.next_state}`}>
                  {t.action}
                </Button>
              ))}
              {payload.operations.filter((o) => !cfg.summary && !PLANNING_OPERATIONS.has(o.key)).map((o) => (
                <Button key={o.key} size="sm" variant="outline" disabled={opBusy} className={o.tone === "danger" ? "text-destructive" : undefined} onClick={() => (o.fields.length || o.confirm || o.about ? setOp(o) : void runOp(o, {}))}>
                  {o.label}
                </Button>
              ))}
            </div>
          )}
        </DialogHeader>

        <div className="min-h-0 overflow-y-auto px-6 py-4" data-testid="record-body">
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">{error}</p>
          ) : !payload ? (
            <div className="grid gap-3" aria-busy>
              <Bar className="h-5 w-1/3" /><Bar className="h-4 w-2/3" /><Bar className="h-4 w-1/2" /><Bar className="h-32 w-full" />
            </div>
          ) : (
            <div className="grid gap-4">
              {headline.length > 0 && (
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="record-headline">
                  {headline.map((k) => {
                    const f = byName.get(k)!;
                    return (
                      <div key={k} className="rounded-[var(--sd-radius-md,12px)] bg-[var(--sd-bg-soft)] px-3 py-2">
                        <dt className="truncate text-[10.5px] font-medium uppercase tracking-wide text-[var(--sd-quiet)]">{cfg.headlineLabels?.[k] ?? labelOf(f)}</dt>
                        <dd className="mt-0.5 truncate text-[15px] font-semibold text-[var(--sd-ink)]"><FieldValue field={f} value={payload.doc[k]} titles={payload.titles} /></dd>
                      </div>
                    );
                  })}
                </dl>
              )}
              {cfg.summary && <Summary p={payload} cfg={cfg} cropKey="" />}
              {tabIds.length > 0 && (
                <Tabs value={activeTab} onValueChange={setTab}>
                  <div className="overflow-x-auto pb-1">
                    <TabsList>
                      {shownTabs.map((t) => (
                        <TabsTrigger key={t.tab.key} value={t.tab.key}>{t.tab.label}</TabsTrigger>
                      ))}
                      {hasRelated && <TabsTrigger value="__related">{relatedLabel}</TabsTrigger>}
                    </TabsList>
                  </div>
                  {shownTabs.map((t) => (
                    <TabsContent key={t.tab.key} value={t.tab.key} className="grid gap-6">
                      {t.sections.map(({ s, chunks }) => (
                        <section key={s.key} className="grid gap-3">
                          {s.label && <h3 className="text-[11px] font-medium uppercase tracking-wide text-[var(--sd-quiet)]">{s.label}</h3>}
                          {chunks.map((c, i) =>
                            c.kind === "grid" ? (
                              <div key={i} className={`grid grid-cols-1 gap-x-6 gap-y-3 ${COLS[Math.min(c.columns.length, 4)]}`}>
                                {c.columns.map((col, ci) => (
                                  <div key={ci} className="grid content-start gap-3">
                                    {col.map((f) => (
                                      <FieldRow key={f.fieldname} f={f} doc={doc} editing={editing} titles={payload.titles} onChange={(v) => setField(f.fieldname, v)} />
                                    ))}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div key={i} className="grid gap-1.5">
                                {c.field.label && c.field.label !== s.label && <Label>{c.field.label}</Label>}
                                <ChildTable
                                  label={c.field.label ?? c.field.fieldname}
                                  childDoctype={payload.meta.tables[c.field.fieldname].doctype}
                                  parentField={c.field.fieldname}
                                  fields={payload.meta.tables[c.field.fieldname].fields}
                                  rows={(doc[c.field.fieldname] as Doc[] | undefined) ?? []}
                                  titles={payload.titles}
                                  editing={editing && fieldEditable(c.field, doc) && !cfg.replace?.[c.field.fieldname]}
                                  onChange={(rows) => setField(c.field.fieldname, rows)}
                                />
                              </div>
                            ),
                          )}
                        </section>
                      ))}
                    </TabsContent>
                  ))}
                  {hasRelated && (
                    <TabsContent value="__related">
                      <Related doctype={doctype} related={payload.related} variety={String(payload.titles[`Item::${payload.doc.variety}`] ?? payload.doc.variety ?? "")} />
                    </TabsContent>
                  )}
                </Tabs>
              )}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sd-line)] px-6 py-3">
          {/* everything is done in the app: no way out to the desk form */}
          <span />
          {editing ? (
            <div className="flex gap-2">
              <Button variant="ghost" onClick={cancelEdit} disabled={saving}>Cancel</Button>
              <Button onClick={() => void save()} disabled={saving || !dirty}>{saving ? "Saving…" : "Save"}</Button>
            </div>
          ) : (
            <Button variant="ghost" onClick={requestClose}>Close</Button>
          )}
        </footer>

        {op && <OperationDialog op={op} busy={opBusy} onRun={(v) => void runOp(op, v)} onClose={() => setOp(null)} />}
      </DialogContent>
    </Dialog>
  );
}

function FieldRow({ f, doc, editing, titles, onChange }: { f: FieldMeta; doc: Doc; editing: boolean; titles: Record<string, string>; onChange: (v: unknown) => void }) {
  const editable = editing && fieldEditable(f, doc);
  const required = fieldRequired(f, doc);
  return (
    <div className="grid gap-1" data-field={f.fieldname}>
      <Label>{labelOf(f)}{editable && required ? " *" : ""}</Label>
      {editable ? (
        <FieldInput
          spec={{ fieldname: f.fieldname, label: labelOf(f), fieldtype: f.fieldtype, options: f.options, choices: f.choices?.map((c) => ({ value: c, label: c })) }}
          value={doc[f.fieldname]}
          titles={titles}
          onChange={onChange}
        />
      ) : (
        <div className="min-h-[1.5rem] text-[13.5px] text-[var(--sd-ink)]"><FieldValue field={f} value={doc[f.fieldname]} titles={titles} /></div>
      )}
      {editing && f.description && <p className="text-[11.5px] text-[var(--sd-quiet)]">{f.description}</p>}
    </div>
  );
}
