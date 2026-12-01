import type { Doc } from "@/lib/record-api";

/**
 * What differs per doctype in the modal. Everything else (tabs, sections, labels, child tables, which fields
 * are read-only or required) comes from the doctype's own meta, so a field added to the form shows up here.
 */
export interface RecordConfig {
  /** Fields whose value is shown as a status badge beside the title. */
  statusFields?: string[];
  /** Summary tiles above the tabs: fieldnames (only those with a value are shown). */
  headline?: (doc: Doc) => string[];
  /** Short labels for headline tiles, where the form's label is long. */
  headlineLabels?: Record<string, string>;
  /** Hidden fields to show anyway (derived figures the desk form tucks away). */
  forceShow?: string[];
  /** Fields not to show. */
  hide?: string[];
  /** A form HTML field the desk fills with JS: show these tables in its place. */
  replace?: Record<string, string[]>;
  /** Whether the record can be edited here at all (on top of permission and docstatus). */
  canEdit?: (doc: Doc) => boolean;
  /** Label of the first (untitled) tab. */
  firstTab?: string;
  /** A short Details view: just these fields, no tabs, tables, operations, workflow or editing. */
  summary?: string[];
  /** With `summary`: the Crop Protocol name to open in Crop Material Planning (empty = no link). */
  planning?: (doc: Doc) => string;
}

export const CONFIGS: Record<string, RecordConfig> = {
  "Fertilizer Programme": {
    headline: () => ["farm", "season", "scope_type", "crop", "programme_type"],
    headlineLabels: { crop: "Nutrition profile", scope_type: "Scope" },
  },
  "Block Fertilizer Plan": {
    statusFields: ["status"],
    headline: () => ["block", "application_month", "fertilizer_product_name", "total_kg_required", "progress"],
    headlineLabels: { fertilizer_product_name: "Product", total_kg_required: "Kg required" },
  },
  "Fertilizer Application": {
    headline: () => ["block", "application_date", "fertilizer_product_name", "actual_quantity_applied_kg", "variance_kg"],
    headlineLabels: { fertilizer_product_name: "Product", actual_quantity_applied_kg: "Kg applied", variance_kg: "Variance (kg)" },
  },
  "Fertilizer Store Request": { statusFields: ["status"], headline: () => ["farm", "block", "status"] },
  "Correction Request": { statusFields: ["status"], headline: () => ["farm", "block", "status"] },
  "Fertilizer Budget": { headline: () => ["farm", "fertilizer_programme"] },
  "Leaf Analysis": { headline: () => ["block", "season", "sampling_date", "laboratory"] },
  "Nutrition Profile": { headline: () => ["section", "field_crop", "item"] },
  "Fertigation Programme": { headline: () => ["section", "variety", "farm", "is_active"] },
  "Nutrition Calendar": { headline: () => ["farm", "season"] },
  "Fertilizer Product": { headline: () => ["product_code", "nutrient", "item_group"] },
  "Leaf Analysis Norm": {},
};

/** Operations the server offers that this app does not show. */
export const PLANNING_OPERATIONS: ReadonlySet<string> = new Set<string>();

export const configFor = (doctype: string): RecordConfig => CONFIGS[doctype] ?? {};
