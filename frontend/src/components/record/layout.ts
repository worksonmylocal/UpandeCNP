import { bootstrap } from "@/lib/frappe";
import type { Doc, FieldMeta } from "@/lib/record-api";

/** The doctypes the modal can open: a Link to one of these is a link inside the app, never to the desk. */
/** The records this app opens in its modal (registered with production's record API by hooks.production_record_doctypes). */
export const MODAL_DOCTYPES: ReadonlySet<string> = new Set([
  "Fertilizer Programme", "Block Fertilizer Plan", "Fertilizer Application", "Fertilizer Store Request",
  "Correction Request", "Fertilizer Budget", "Leaf Analysis", "Leaf Analysis Norm", "Nutrition Calendar",
  "Nutrition Profile", "Fertilizer Product", "Fertigation Programme", "Stock Entry",
]);

export const BREAKS = ["Section Break", "Column Break", "Tab Break"];
const NO_VALUE = ["Section Break", "Column Break", "Tab Break", "HTML", "Heading", "Button", "Image", "Fold"];

/**
 * A `depends_on` / `read_only_depends_on` / `mandatory_depends_on` expression, the way the desk reads it:
 * `eval:<js>` over `doc`, or a bare fieldname meaning "has a value". An expression this cannot read counts as
 * true for visibility (the field stays visible) rather than hiding data; the server is the judge of anything else.
 */
export function evalCondition(expr: string | null | undefined, doc: Doc, fallback = true): boolean {
  if (!expr) return fallback;
  if (expr.startsWith("eval:")) {
    try {
      const roles = bootstrap().roles;
      const frappeStub = { user: { has_role: (r: string) => roles.includes(r) }, boot: {} };
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      return !!new Function("doc", "frappe", `return (${expr.slice(5)});`)(doc, frappeStub);
    } catch {
      return fallback;
    }
  }
  const v = doc[expr];
  return !(v === undefined || v === null || v === "" || v === 0 || v === false);
}

export interface Section {
  key: string;
  label: string | null;
  field: FieldMeta | null;
  fields: FieldMeta[]; // in order, with Column Breaks kept so the grid can split them
}
export interface Tab {
  key: string;
  label: string;
  field: FieldMeta | null;
  sections: Section[];
}

/** Tabs -> sections -> fields (with column breaks), from the doctype's field order. */
export function buildLayout(fields: FieldMeta[], firstTabLabel = "Details"): Tab[] {
  const tabs: Tab[] = [];
  let tab: Tab | null = null;
  let sec: Section | null = null;
  const newTab = (f: FieldMeta | null) => {
    tab = { key: f?.fieldname ?? "__details", label: f?.label || firstTabLabel, field: f, sections: [] };
    tabs.push(tab);
    sec = null;
  };
  const newSection = (f: FieldMeta | null) => {
    if (!tab) newTab(null);
    sec = { key: f?.fieldname ?? `__s${tab!.sections.length}`, label: f?.label ?? null, field: f, fields: [] };
    tab!.sections.push(sec);
  };
  for (const f of fields) {
    if (f.fieldtype === "Tab Break") newTab(f);
    else if (f.fieldtype === "Section Break") newSection(f);
    else {
      if (!sec) newSection(null);
      sec!.fields.push(f);
    }
  }
  return tabs;
}

export interface VisibilityOpts {
  /** Hidden fields to show anyway (derived figures the desk form tucks away). */
  forceShow?: ReadonlySet<string>;
  hide?: ReadonlySet<string>;
}

export function fieldVisible(f: FieldMeta, doc: Doc, o: VisibilityOpts = {}): boolean {
  if (o.hide?.has(f.fieldname)) return false;
  if (f.hidden && !o.forceShow?.has(f.fieldname)) return false;
  return evalCondition(f.depends_on, doc);
}
export function sectionVisible(s: Section, doc: Doc, o: VisibilityOpts = {}): boolean {
  return !s.field || fieldVisible(s.field, doc, o);
}
export function tabVisible(t: Tab, doc: Doc, o: VisibilityOpts = {}): boolean {
  return !t.field || fieldVisible(t.field, doc, o);
}

export const hasValue = (v: unknown) => !(v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0));
export const isValueField = (f: FieldMeta) => !NO_VALUE.includes(f.fieldtype);

/** What the user may edit: not read-only, not read-only by condition, and a type the modal can edit. */
export const EDITABLE_TYPES = [
  "Data", "Small Text", "Text", "Long Text", "Int", "Float", "Currency", "Percent", "Check", "Select", "Date", "Link",
  "Phone", "Text Editor", "Table",
];
export function fieldEditable(f: FieldMeta, doc: Doc): boolean {
  if (f.read_only || !EDITABLE_TYPES.includes(f.fieldtype)) return false;
  return !evalCondition(f.read_only_depends_on, doc, false);
}
export function fieldRequired(f: FieldMeta, doc: Doc): boolean {
  return !!f.reqd || evalCondition(f.mandatory_depends_on, doc, false);
}

/** Columns a child table shows: the ones flagged for list view, else the first few data fields. */
export function tableColumns(fields: FieldMeta[]): FieldMeta[] {
  const shown = fields.filter((f) => isValueField(f) && !f.hidden && f.fieldtype !== "Table");
  const flagged = shown.filter((f) => f.in_list_view);
  return (flagged.length ? flagged : shown).slice(0, 8);
}

const nf = (v: number, max = 2) => v.toLocaleString("en-US", { maximumFractionDigits: max });

export interface FormatCtx {
  titles: Record<string, string>;
}

/** A stored value as text, by field type. Links are handled by the caller (they become in-app links). */
export function formatValue(f: Pick<FieldMeta, "fieldtype" | "options" | "precision">, v: unknown): string {
  if (!hasValue(v)) return "";
  switch (f.fieldtype) {
    case "Check":
      return v ? "Yes" : "No";
    case "Int":
      return nf(Number(v), 0);
    case "Float":
    case "Currency":
      return nf(Number(v), f.precision ? Number(f.precision) : 3);
    case "Percent":
      return `${nf(Number(v), 2)}%`;
    case "Date":
      return String(v).slice(0, 10);
    case "Datetime":
      return String(v).slice(0, 16).replace("T", " ");
    default:
      return String(v);
  }
}

export const titleOf = (titles: Record<string, string>, doctype: string | null, v: unknown) =>
  (doctype && titles[`${doctype}::${String(v)}`]) || String(v ?? "");

export function labelOf(f: { label: string | null; fieldname: string }): string {
  return f.label || f.fieldname.replace(/^custom_(sf_)?/, "").replace(/_/g, " ");
}
