/**
 * What the rig shows, from the mix lab's result: each stock tank's volume and strength, whether a severe clash sits
 * in it, and the field's estimated EC at the injection ratio. Pure: no DOM.
 */
import type { MixResult, TankOut } from "@/lib/chem";
import { LEVEL_MAX, LEVEL_MIN, type TankKey } from "./geometry";

export interface TankView {
  key: TankKey;
  volume: number;
  kg: number;
  /** stock strength, g of product per litre */
  gl: number;
  ec: number | null;
  severe: string[];
  caution: number;
  level: number;
  tint: number;
}
export interface RigView {
  tanks: Record<TankKey, TankView>;
  dilution: number;
  fieldEc: number | null;
  live: boolean;
}

const SIZES = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
/** The tank size the drawing stands for: the next standard size above the larger of the two volumes. */
export const capacityOf = (volumes: number[]) => {
  const most = Math.max(0, ...volumes) * 1.1;
  return SIZES.find((s) => s >= most) ?? most;
};

const empty = (key: TankKey): TankView => ({ key, volume: 0, kg: 0, gl: 0, ec: null, severe: [], caution: 0, level: LEVEL_MIN, tint: 0 });

export function viewOf(result: MixResult | null, dilution: number): RigView {
  const d = dilution > 0 ? dilution : 100;
  if (!result) return { tanks: { A: empty("A"), B: empty("B") }, dilution: d, fieldEc: null, live: false };
  const byKey = (k: TankKey): TankOut | undefined => result.tanks.find((t) => t.tank === k);
  const cap = capacityOf(result.tanks.map((t) => t.volume_l || 0));
  const tank = (k: TankKey): TankView => {
    const t = byKey(k);
    if (!t) return empty(k);
    const gl = t.volume_l > 0 ? (t.kg_total * 1000) / t.volume_l : 0;
    const share = cap > 0 ? Math.min(1, (t.volume_l || 0) / cap) : 0;
    return {
      key: k,
      volume: t.volume_l || 0,
      kg: t.kg_total || 0,
      gl,
      ec: t.ions.length ? t.ec_ms : null,
      severe: t.rules.filter((r) => r.severity === "Severe" && !r.conditional).map((r) => r.effect),
      caution: t.rules.filter((r) => r.severity !== "Severe" || r.conditional).length,
      level: LEVEL_MIN + (LEVEL_MAX - LEVEL_MIN) * share,
      tint: t.volume_l > 0 ? 0.08 + 0.42 * Math.min(1, gl / 250) : 0,
    };
  };
  return { tanks: { A: tank("A"), B: tank("B") }, dilution: result.field?.dilution || d, fieldEc: result.field ? result.field.ec_ms : null, live: true };
}

const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

/** The card's readout: the ratio, each tank's strength and the field EC. */
export function readoutOf(v: RigView, focus: TankKey | null = null): string {
  if (!v.live) return `1:${n0(v.dilution)} · A — · B — · EC —`;
  if (focus) {
    const t = v.tanks[focus];
    const clash = t.severe.length ? ` · ${t.severe[0]}` : "";
    return `Tank ${focus} · ${n0(t.volume)} L · ${n0(t.gl)} g/L · stock EC ${t.ec === null ? "—" : n1(t.ec)}${clash}`;
  }
  const ec = v.fieldEc === null ? "—" : `${n1(v.fieldEc)} mS/cm (est.)`;
  return `1:${n0(v.dilution)} · A ${n0(v.tanks.A.gl)} g/L · B ${n0(v.tanks.B.gl)} g/L · EC ${ec}`;
}
