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
  /** Work Management is installed: labour can be sent there to be planned, costed and paid. */
  wm_installed: boolean;
}
export const getBootstrap = () => rpc<Boot>("get_bootstrap");

export interface PlanRow {
  block: string;
  fertilizer_product: string;
  fertilizer_product_name?: string;
  application_month: string;
  application_year?: number;
  total_kg_required: number;
  status: string;
  /** due: days until its month starts (0 = this month) */
  days?: number;
  /** overdue: days since its month ended */
  days_overdue?: number;
}
export interface Overview {
  summary: { total_plans: number; applied: number; issued: number; planned: number; total_kg: number; blocks: number; pending_requests: number; pct_applied: number };
  kpis: { total_budget: number; total_actual: number; variance: number; variance_pct: number; cost_per_ha: number; cost_per_ha_budget: number; pct_complete: number; blocks: number; overdue: number; pending_requests: number };
  due: { upcoming: PlanRow[]; overdue: PlanRow[]; upcoming_count: number; overdue_count: number };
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
export interface LabourNorm {
  activity: string;
  application_method: string | null;
  basis: string;
  man_days_per_unit: number;
  uom: string | null;
  wm_activity: string | null;
}
export interface Settings {
  season_start_month: string | null;
  upcoming_alert_days: number | null;
  variance_threshold_pct: number | null;
  require_programme_approval: 0 | 1;
  scope_farm: string | null;
  labour_to_work_management: 0 | 1;
  labour_horizon_weeks: number | null;
  labour_monthly_rounds: string | null;
  labour_round_week: number | null;
  labour_follow_production: 0 | 1;
  labour_person_days: string | null;
  lookup_pubchem: 0 | 1;
  farms: FarmRow[];
  programme_approvers: ApproverRow[];
  labour_norms: LabourNorm[];
  /** the Select fields' choices, as the doctypes have them */
  choices: {
    season_start_month: string[]; labour_monthly_rounds: string[]; labour_person_days: string[];
    activity: string[]; application_method: string[]; basis: string[];
  };
  wm_installed: boolean;
  /** why "Keep decimals" cannot be chosen (Work Management keeps whole person-days), else null */
  keep_decimals_note: string | null;
  production_labour_mode: string | null;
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
  /** where it stands in production today */
  section_name: string | null;
  current_stage: string | null;
  cycle_week: number | null;
  days_to_harvest: number | null;
  labour_person_days: number | null;
  /** where it stands in crop nutrition this season */
  plans: number;
  plans_applied: number;
  last_application: string | null;
  last_leaf_analysis: string | null;
}
export const listBlocks = (farm?: string | null, season?: string | null) => rpc<{ rows: BlockRow[] }>("list_blocks", { farm, season });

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
  weekly: { week: string; kg: number }[];
  store: { total: number; issued: number; waiting: number; latest: { name: string; transaction_date: string; state: string | null; block: string | null; fertilizer_product_name: string | null; qty: number }[] } | null;
  corrections: { counts: Record<string, number>; pending: { name: string; request_type: string; block: string | null; fertilizer_product_name: string | null; original_quantity: number; corrected_quantity: number; requester_name: string | null; requested_on: string }[] } | null;
  budgets: { name: string; season: string; fertilizer_programme: string | null; total_budget_ksh: number; total_actual: number; total_variance_ksh: number; cost_per_ha_budget: number; cost_per_ha_actual: number }[];
  programmes: Record<string, number> | null;
  leaf_recent: { name: string; block: string | null; sampling_date: string | null; laboratory: string | null; ctx_variety: string | null; ctx_stage: string | null }[];
  fertigation: { name: string; title: string | null; section: string | null; variety: string | null; farm: string | null; ctx_blocks: number; ctx_area_ha: number }[];
  /** Kg planned and applied per application month, in season order. */
  plan_vs_applied: { month: string; planned: number; applied: number }[];
  production: { blocks: number; area_ha: number; plants: number; labour_person_days: number; labour_days: number; in_cycle: number; stages: { stage: string; blocks: number }[]; varieties: { variety: string; blocks: number }[] } | null;
}
export const getDashboard = (farm?: string | null, season?: string | null) => rpc<Dashboard>("get_dashboard", { farm, season });

// -- leaf analysis against the norms ---------------------------------------------------------------------

export interface LeafReading {
  nutrient: string;
  value: number;
  unit: string | null;
  low: number | null;
  high: number | null;
  status: string | null;
}
export interface LeafBlock {
  name: string;
  block: string;
  block_name: string;
  season: string | null;
  sampling_date: string | null;
  laboratory: string | null;
  submitted: boolean;
  section: string | null;
  variety: string | null;
  readings: LeafReading[];
}
export const leafVsNorms = (farm?: string | null, season?: string | null) => rpc<{ blocks: LeafBlock[] }>("leaf_vs_norms", { farm, season });

// -- labour: what the plans need, and Work Management's plan and actuals for it -------------------------------

export interface LabourFigures {
  man_days: number;
  planned_person_days: number;
  planned_cost: number;
  actual_person_days: number;
  actual_cost: number;
  confirmed_cost: number;
  paid_cost: number;
}
export interface LabourRow extends LabourFigures {
  name: string;
  /** the norm's man-days before the "Planned person-days" rounding */
  man_days_exact: number;
  farm: string | null;
  block: string | null;
  section: string | null;
  activity: string;
  method: string | null;
  /** ISO week ("2026-W49") or month ("2026-12") */
  period: string;
  from_date: string;
  to_date: string;
  quantity: number;
  basis: string | null;
  uom: string | null;
  wm_planner: string | null;
  wm_note: string | null;
  wm_state: string | null;
  planned_qty: number;
  actual_qty: number;
}
export interface Labour {
  window: [string, string];
  wm_installed: boolean;
  wm_active: boolean;
  /** the rule in force: whether production's labour mode is followed, and what that means now */
  rule: {
    follow_production: boolean; production_mode: string | null; enabled: boolean; sends: boolean; text: string;
    monthly_rounds: string; round_week: number | null; person_days: string;
  };
  has_norms: boolean;
  totals: LabourFigures;
  by_activity: (LabourFigures & { activity: string })[];
  by_period: (LabourFigures & { period: string })[];
  rows: LabourRow[];
  result?: { window: [string, string]; needs: number; man_days: number; dropped: number; sent: number; notes: string[]; gated?: string };
}
export const getLabour = (farm?: string | null, from_date?: string | null, to_date?: string | null) =>
  rpc<Labour>("get_labour", { farm, from_date, to_date });
export const sendLabour = (farm?: string | null, from_date?: string | null, to_date?: string | null) =>
  rpc<Labour>("send_labour", { farm, from_date, to_date });
