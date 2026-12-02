/** The chemistry endpoints (upandecnp.upandecnp.chemistry): compounds, their structures, and what a tank mix releases. */
import { call } from "@/lib/frappe";

const M = "upandecnp.upandecnp.chemistry.";

export interface CompoundRow {
  name: string;
  formula: string | null;
  display_formula: string | null;
  kind: string | null;
  charge: number;
  pubchem_cid: number | null;
  molar_mass: number | null;
  structure_dim: "3D" | "2D" | "" | null;
}
export interface IonRow {
  ion: string;
  symbol: string;
  charge: number;
  moles_per_mole: number;
}
export interface Compound extends CompoundRow {
  smiles: string | null;
  iupac_name: string | null;
  notes: string | null;
  sdf: string | null;
  ions: IonRow[];
  /** fertiliser products that carry it, with their % of it */
  products: { product: string; product_name: string | null; percent: number }[];
  can_lookup: boolean;
}

export const listCompounds = (search?: string) => call<{ rows: CompoundRow[]; lookup_enabled: boolean; can_write: boolean }>(M + "list_compounds", { search: search || null });
export const getCompound = (name: string) => call<Compound>(M + "get_compound", { name });
/** Fetch (or refresh) a compound from PubChem by name or CID and cache it in the Chemical Compound record. */
export const lookupCompound = (query: string, refresh = false) => call<{ name: string }>(M + "lookup_compound", { query, refresh: refresh ? 1 : 0 });

export interface MixProduct {
  key: string;
  label: string;
}
export interface MixLine {
  /** a Fertilizer Product name, or "item:<Item code>" for an Item with its own composition */
  product: string;
  kg?: number;
  /** % w/v of the tank: kg = pct / 100 * volume_l */
  pct?: number;
}
export interface MixTankIn {
  tank: "A" | "B";
  volume_l: number;
  ph?: number | null;
  lines: MixLine[];
}
export interface IonOut {
  ion: string;
  symbol: string;
  charge: number;
  mmol_l: number;
  meq_l: number;
  g_l: number;
}
export interface RuleHit {
  rule: string;
  ion_a: string;
  ion_b: string | null;
  symbol_a: string;
  symbol_b: string | null;
  effect: string;
  severity: "Severe" | "Caution" | "Info";
  advice: string | null;
  product_formed: string | null;
  /** the rule depends on pH and the tank's pH was not given (or matched only the condition) */
  conditional: boolean;
  ph_note: string | null;
  /** the products in the tank that bring each side */
  products_a: string[];
  products_b: string[];
}
/** A two-ion rule whose ions both reach the water line once the stocks are injected, and whether it clashes there. */
export interface LineHit {
  rule: string;
  ion_a: string;
  ion_b: string;
  symbol_a: string;
  symbol_b: string;
  effect: string;
  severity: "Severe" | "Caution" | "Info";
  advice: string | null;
  product_formed: string | null;
  conditional: boolean;
  ph_note: string | null;
  /** each ion in the line, mmol/L */
  mmol_a: number;
  mmol_b: number;
  /** mmol_a x mmol_b, and the rule's limit for it (null: never clashes in the line) */
  ion_product: number;
  limit: number | null;
  clashes: boolean;
}
export interface TankOut {
  tank: "A" | "B";
  volume_l: number;
  ph: number | null;
  kg_total: number;
  products: { product: string; label: string; kg: number; mapped: boolean }[];
  ions: IonOut[];
  /** an estimate from the cations' meq/L (EC mS/cm ~ meq/L / 10), stock solution */
  ec_ms: number;
  rules: RuleHit[];
}
export interface MixResult {
  tanks: TankOut[];
  /** what reaches the drippers when each stock tank is injected at 1:dilution */
  field: { dilution: number; ions: IonOut[]; ec_ms: number; rules: LineHit[] };
  split: {
    A: string[];
    B: string[];
    moves: { product: string; label: string; from: "A" | "B"; to: "A" | "B" }[];
    clashes_now: number;
    clashes_after: number;
    /** rules a split cannot fix (pH conditions, a product clashing with itself) */
    remaining: string[];
  };
  unmapped: string[];
  products: MixProduct[];
}
export const analyseMix = (tanks: MixTankIn[], dilution = 100) => call<MixResult>(M + "analyse_mix", { tanks, dilution });
export interface MixProductRow extends MixProduct {
  mapped: boolean;
  nutrient: string | null;
  ions: string[];
}
export const mixProducts = () =>
  call<{ rows: MixProductRow[]; rules: { rule: string; ion_a: string; ion_b: string; severity: string }[] }>(M + "mix_products", {});
