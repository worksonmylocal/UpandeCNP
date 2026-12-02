/** Every record type's page: the doctype is the backend, the work happens here. */
import type { View } from "@/lib/router";

export type ColKind = "text" | "kg" | "number" | "date" | "status" | "pct" | "money" | "check" | "ha";
export interface Col {
  field: string;
  label: string;
  kind?: ColKind;
  /** A figure production keeps (the block's variety, area, stage...), not this record: shown tinted. */
  production?: boolean;
}
export interface RecordsPageDef {
  doctype: string;
  title: string;
  description: string;
  columns: Col[];
  /** A farm filter applies (the doctype carries a farm). */
  byFarm: boolean;
  /** Label of the New button ("" = no New: these records are made by the app's flows, not by hand). */
  create: string;
  /** Rows open in the desk (records another module owns and approves, e.g. the stores' Material Requests). */
  openInDesk?: boolean;
}

/** Where the record's block stands in production today (app_api._with_production). */
const P = (field: string, label: string, kind?: ColKind): Col => ({ field, label, kind, production: true });
const BLOCK_CONTEXT: Col[] = [
  P("ctx_section", "Section"), P("ctx_variety", "Variety"), P("ctx_area_ha", "Ha", "ha"), P("ctx_plants", "Plants", "number"),
  P("ctx_stage", "Stage"), P("ctx_week", "Week", "number"),
];

export const RECORD_PAGES: Partial<Record<View, RecordsPageDef>> = {
  programmes: {
    doctype: "Fertilizer Programme", title: "Programmes", byFarm: true, create: "New programme",
    description: "Each season's feeding plan for a farm, section or block: its blocks, products and rates, signed off and sent to the field.",
    columns: [{ field: "name", label: "Programme" }, { field: "farm", label: "Farm" }, { field: "season", label: "Season" },
      { field: "scope_type", label: "Scope" }, { field: "programme_type", label: "Type" }, { field: "docstatus", label: "Status", kind: "status" },
      P("ctx_blocks", "Blocks", "number"), P("ctx_area_ha", "Ha", "ha")],
  },
  plans: {
    doctype: "Block Fertilizer Plan", title: "Block Plans", byFarm: true, create: "",
    description: "What each block gets each month, from its submitted programme: planned, issued, applied and verified.",
    columns: [{ field: "block", label: "Block" }, { field: "application_month", label: "Month" },
      { field: "fertilizer_product_name", label: "Product" }, { field: "total_kg_required", label: "Kg", kind: "kg" },
      { field: "status", label: "Status", kind: "status" }, { field: "progress", label: "Progress", kind: "pct" }, ...BLOCK_CONTEXT],
  },
  budgets: {
    doctype: "Fertilizer Budget", title: "Budgets", byFarm: true, create: "New budget",
    description: "Each programme's fertiliser budget against what was actually spent.",
    columns: [{ field: "name", label: "Budget" }, { field: "season", label: "Season" }, { field: "fertilizer_programme", label: "Programme" },
      { field: "total_budget_ksh", label: "Budget", kind: "money" }, { field: "total_actual", label: "Actual", kind: "money" },
      { field: "total_variance_ksh", label: "Variance", kind: "money" }, { field: "cost_per_ha_budget", label: "Budget / ha", kind: "money" },
      { field: "cost_per_ha_actual", label: "Actual / ha", kind: "money" }],
  },
  applications: {
    doctype: "Fertilizer Application", title: "Applications", byFarm: true, create: "",
    description: "What the field teams applied, block by block, against the plan (recorded on the phone).",
    columns: [{ field: "application_date", label: "Date", kind: "date" }, { field: "block", label: "Block" },
      { field: "fertilizer_product_name", label: "Product" }, { field: "planned_quantity_kg", label: "Planned", kind: "kg" },
      { field: "actual_quantity_applied_kg", label: "Applied", kind: "kg" }, { field: "variance_kg", label: "Variance", kind: "kg" },
      { field: "supervisor_name", label: "Supervisor" }, { field: "applicators", label: "Applicators", kind: "number" },
      ...BLOCK_CONTEXT, P("ctx_labour_days", "Labour days (30d)", "number")],
  },
  "store-requests": {
    doctype: "Material Request", title: "Store Requests", byFarm: true, create: "", openInDesk: true,
    description: "Fertiliser asked of the farm store for a block's plan (raised from the field app as a Material Request), and whether the stores issued it. The stores approve and issue them in the desk.",
    columns: [{ field: "name", label: "Request" }, { field: "transaction_date", label: "Date", kind: "date" }, { field: "block", label: "Block" },
      { field: "fertilizer_product_name", label: "Product" }, { field: "application_month", label: "Month" }, { field: "qty", label: "Asked", kind: "kg" },
      { field: "planned_kg", label: "Planned", kind: "kg" }, { field: "state", label: "Status", kind: "status" },
      P("ctx_section", "Section"), P("ctx_variety", "Variety"), P("ctx_stage", "Stage")],
  },
  corrections: {
    doctype: "Correction Request", title: "Corrections", byFarm: true, create: "",
    description: "Changes asked to a submitted application or store request, waiting for (or past) a decision.",
    columns: [{ field: "name", label: "Request" }, { field: "requested_on", label: "Asked", kind: "date" }, { field: "request_type", label: "Type" },
      { field: "block", label: "Block" }, { field: "original_quantity", label: "Was", kind: "kg" }, { field: "corrected_quantity", label: "Now", kind: "kg" },
      { field: "requester_name", label: "By" }, { field: "status", label: "Status", kind: "status" },
      P("ctx_section", "Section"), P("ctx_variety", "Variety")],
  },
  leaf: {
    doctype: "Leaf Analysis", title: "Leaf Analysis", byFarm: true, create: "New leaf analysis",
    description: "Each block's leaf analysis for the season: the nutrient levels that adjust its programme.",
    columns: [{ field: "block", label: "Block" }, { field: "season", label: "Season" },
      { field: "sampling_date", label: "Sampled", kind: "date" }, { field: "laboratory", label: "Laboratory" }, { field: "docstatus", label: "Status", kind: "status" },
      ...BLOCK_CONTEXT],
  },
  calendars: {
    doctype: "Nutrition Calendar", title: "Nutrition Calendars", byFarm: true, create: "New calendar",
    description: "A farm's season: when each nutrient goes on, how the potassium is split, and the crop's events (flush, flowering, harvest, sampling).",
    columns: [{ field: "name", label: "Calendar" }, { field: "farm", label: "Farm" }, { field: "season", label: "Season" }],
  },
  profiles: {
    doctype: "Nutrition Profile", title: "Nutrition Profiles", byFarm: false, create: "New profile",
    description: "What a crop takes out per tonne of yield, its yield tiers and compost netting: the rules every programme is calculated from.",
    columns: [{ field: "crop_name", label: "Profile" }, { field: "section", label: "Section" }, { field: "field_crop", label: "Field crop" }, { field: "item", label: "Produce" }],
  },
  norms: {
    doctype: "Leaf Analysis Norm", title: "Leaf Norms", byFarm: false, create: "New norm",
    description: "The normal range of each nutrient in the leaf, per profile: what a leaf analysis is read against.",
    columns: [{ field: "crop", label: "Profile" }, { field: "nutrient", label: "Nutrient" }, { field: "low", label: "Low", kind: "number" },
      { field: "high", label: "High", kind: "number" }, { field: "midpoint", label: "Midpoint", kind: "number" }, { field: "unit", label: "Unit" }],
  },
  products: {
    doctype: "Fertilizer Product", title: "Fertiliser Products", byFarm: false, create: "New product",
    description: "The fertilisers a programme can use, by the nutrient they carry, and how their stock items are found.",
    columns: [{ field: "product_name", label: "Product" }, { field: "product_code", label: "Code" }, { field: "nutrient", label: "Nutrient" },
      { field: "item_group", label: "Item group" }],
  },
  fertigation: {
    doctype: "Fertigation Programme", title: "Fertigation", byFarm: false, create: "New programme",
    description: "What a fertigated crop is fed and watered, week by week or stage by stage: EC, pH, irrigation, base feeding, foliar and drench. One per section, or per variety and farm where they are fed differently; the protocol shows the one that applies.",
    columns: [{ field: "title", label: "Programme" }, { field: "section", label: "Section" }, { field: "variety", label: "Variety" },
      { field: "farm", label: "Farm" }, { field: "is_active", label: "Active", kind: "check" },
      P("ctx_blocks", "Blocks growing it", "number"), P("ctx_area_ha", "Ha", "ha")],
  },
};
