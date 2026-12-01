/** The Crop Nutrition app's endpoints (upandecnp.upandecnp.app_api), in production's {data} / {error} envelope. */
import { call, isError, type Envelope } from "@/lib/frappe";

const M = "upandecnp.upandecnp.app_api.";
const rpc = <T>(method: string, args: Record<string, unknown> = {}) => call<T>(M + method, args);

export { isError };
export type { Envelope };

export interface Section {
  name: string;
  crop_key: string;
  accent_color: string | null;
}

export interface Boot {
  farms: string[];
  sections: Section[];
  seasons: string[];
  can_manage: boolean;
  production_url: string;
}
export const getBootstrap = () => rpc<Boot>("get_bootstrap");

export interface PlanRow {
  block: string;
  fertilizer_product: string;
  application_month: string;
  total_kg_required: number;
  status: string;
  days?: number;
}
export interface Overview {
  summary: { total_plans: number; applied: number; issued: number; planned: number; total_kg: number; blocks: number; pending_requests: number; pct_applied: number };
  kpis: { total_budget: number; total_actual: number; variance: number; variance_pct: number; cost_per_ha: number; cost_per_ha_budget: number; pct_complete: number; blocks: number; overdue: number; pending_requests: number };
  due: { upcoming: PlanRow[]; overdue: PlanRow[] };
}
export const getOverview = (farm?: string | null, season?: string | null) => rpc<Overview>("get_overview", { farm, season });

export interface FarmRow {
  farm: string;
  is_active: 0 | 1;
  farm_manager: string | null;
  warehouse: string | null;
  default_profile: string | null;
  external_farm_code: string | null;
}
export interface ApproverRow {
  approver: string;
  title: string | null;
}
export interface Settings {
  upcoming_alert_days: number | null;
  variance_threshold_pct: number | null;
  require_programme_approval: 0 | 1;
  scope_farm: string | null;
  farms: FarmRow[];
  programme_approvers: ApproverRow[];
  can_manage: boolean;
}
export const getSettings = () => rpc<Settings>("get_settings");
export const saveSettings = (data: Partial<Settings>) => rpc<Settings>("save_settings", { data });

export type Row = Record<string, string | number | null>;
export interface ListResult {
  rows: Row[];
  total: number;
  can_create: boolean;
  submittable: boolean;
}
export const listRecords = (doctype: string, farm?: string | null, search?: string, start = 0, limit = 50) =>
  rpc<ListResult>("list_records", { doctype, farm, search: search || null, start, limit });

export interface BlockRow {
  name: string;
  block_name: string;
  section: string | null;
  farm: string | null;
  production_section: string | null;
  crop: string | null;
  area_ha: number;
  tree_count: number;
  planting_year: number | null;
  variety: string | null;
  previous_year_yield_kg_ha: number;
}
export const listBlocks = (farm?: string | null) => rpc<{ rows: BlockRow[] }>("list_blocks", { farm });

export interface AttendanceRow {
  name: string;
  employee: string;
  employee_name: string | null;
  date: string;
  status: string;
  farm: string | null;
  note: string | null;
  marked_by: string | null;
}
export const listAttendance = (farm?: string | null, date?: string) => rpc<{ rows: AttendanceRow[] }>("list_attendance", { farm, date });

// -- the programme builder ------------------------------------------------------------------------------

export interface Step {
  key: string;
  label: string;
  done: boolean;
  detail: string;
}
export interface SignOff {
  approver: string;
  title: string | null;
  signed: boolean;
  signed_on: string | null;
  mine: boolean;
}
export interface ProgrammeProduct {
  product: string;
  nutrient: string | null;
  item: string | null;
  item_name: string | null;
  available: number;
  required: number;
  shortfall: number;
}
export interface Programme {
  name: string;
  season: string;
  farm: string;
  crop: string;
  docstatus: 0 | 1 | 2;
  workflow_state: string | null;
  period_type: string;
  start_month: string | null;
  end_month: string | null;
  production_calendar: string | null;
  leaf_warning: string | null;
  blocks: number;
  lines: number;
  sections: string[];
  products: ProgrammeProduct[];
  actions: {
    editable: boolean;
    steps?: Step[];
    next: string | null;
    sign_off?: { rows: SignOff[]; done: boolean };
    ready_to_send?: boolean;
    blocked: string | null;
  };
  scope_type: string;
  scope_section: string | null;
  scope_block: string | null;
  programme_type: string;
  single_product: string | null;
  product_options: string[];
  approval_required: boolean;
  transitions: string[];
  can_write: boolean;
  can_delete: boolean;
  can_submit: boolean;
}
export const getProgramme = (name: string) => rpc<Programme>("get_programme", { name });

export interface ProgrammeForm {
  profiles: { name: string; crop_name: string; section: string | null }[];
  calendars: { name: string; farm: string; season: string }[];
  sections: { name: string; label: string }[];
  blocks: { name: string; label: string; section: string | null }[];
  default_profile: string | null;
  months: string[];
}
export const programmeForm = (farm: string | null) => rpc<ProgrammeForm>("programme_form", { farm });
export interface NewProgramme {
  farm: string;
  season: string;
  crop: string;
  production_calendar: string;
  scope_type: string;
  scope_section?: string | null;
  scope_block?: string | null;
  period_type: string;
  start_month?: string | null;
  end_month?: string | null;
}
export const newProgramme = (data: NewProgramme) => rpc<{ name: string }>("new_programme", { data });

export type StepKey = "pull_blocks" | "load_products" | "set_item" | "calculate" | "sign" | "send" | "workflow" | "submit" | "delete";
export const programmeStep = (name: string, step: StepKey, args: { product?: string | null; item?: string; value?: 0 | 1; approver?: string; action?: string } = {}) =>
  rpc<Programme & { deleted?: string }>("programme_step", { name, step, ...args });

export interface ItemOption {
  item_code: string;
  item_name: string;
  stock_uom: string;
  stock_qty: number;
}
export interface ProductChoices {
  product: string;
  rule: { nutrient: string; rate_per_tonne: number; bag_weight_kg: number; product_nutrient_pct: number; apply_compost_netting: 0 | 1 } | null;
  current: string | null;
  options: ItemOption[];
}
export const productChoices = (name: string, product: string) => rpc<ProductChoices>("product_choices", { name, product });

export interface RateGrid {
  products: { product: string; product_name: string }[];
  sections: { section: string | null; blocks: { block: string; area_ha: number; tree_count: number; yield_tier: string | null; rates: { product: string; product_name: string; kg_per_ha: number }[] }[] }[];
}
export const rateGrid = (name: string) => rpc<RateGrid>("rate_grid", { name });
export const saveRates = (name: string, rates: { block: string; product: string; kg_per_ha: number }[]) => rpc<Programme>("save_rates", { name, rates });

export const programmeExcelUrl = (name: string, section?: string) =>
  `/api/method/upandecnp.upandecnp.api.export_programme_excel?programme=${encodeURIComponent(name)}${section ? `&section=${encodeURIComponent(section)}` : ""}`;

// -- the dashboard panels -------------------------------------------------------------------------------

export interface Dashboard {
  monthly: { month: string; qty: number; cost: number }[];
  products: { product: string; product_name?: string; qty: number }[];
  stock: { product: string; item_code: string; qty: number }[];
  leaf: { nutrient: string; count: number }[];
  progress: { section: string; total_blocks: number; pct_complete: number; counts: Record<"Completed" | "In Progress" | "Pending" | "Behind Schedule", number> }[];
  variance: { name: string; block: string; fertilizer_product: string; fertilizer_product_name?: string; application_date: string; planned_quantity_kg: number; actual_quantity_applied_kg: number; variance_kg: number; variance_pct: number }[];
  recent: { block: string; fertilizer_product: string; fertilizer_product_name?: string; actual_quantity_applied_kg: number; application_date: string; supervisor: string | null; applied_in_full: 0 | 1 }[];
  attendance: Record<string, number> | null;
}
export const getDashboard = (farm?: string | null, season?: string | null) => rpc<Dashboard>("get_dashboard", { farm, season });
