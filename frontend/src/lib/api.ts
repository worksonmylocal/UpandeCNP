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
