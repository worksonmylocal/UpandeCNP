/**
 * The mix lab's simulation: a timeline, in minutes, of making up the two stock tanks and injecting them, built from
 * the mix's result and the Compound Compatibility Rules it triggered. Pure (no DOM), so the rig figure, the 3D
 * clash view and the readout all read the same clock.
 *
 * The timings are illustrative rules of thumb, not a dissolution or precipitation model:
 * - FILL: each tank fills with water in 2 min.
 * - Dosing: each product is poured in turn, 0.5 min plus 0.02 min per kg.
 * - Dissolving starts as a product goes in and takes 1 min plus 0.25 min per kg, slowed by the stock's strength
 *   (x (1 + g/L / 250)): a stronger stock is nearer its solubility, so the last kilos go in slower.
 * - The stirrer runs from the fill until 3 min after the last product has dissolved.
 * - A rule's ions meet once a quarter of the later of its two products has dissolved. What happens next comes from
 *   the rule's severity alone (SEVERITY_FX): how soon the solid appears, how long it clouds, how long it settles,
 *   the lamp, and whether it blocks the filter. Nothing here knows any compound.
 * - Injection starts when both tanks are made up; the EC cell reaches the dripper EC in 3 min. A rule that still
 *   clashes diluted in the line (analyse_mix's field.rules) precipitates there on the same severity clock.
 */
import type { LineHit, MixResult, RuleHit, TankOut } from "@/lib/chem";

export type TankKey = "A" | "B";
export type Lamp = "off" | "ok" | "warn" | "bad";
export type Verdict = "empty" | "viable" | "risky" | "fail";

/** What a rule's severity looks like when its ions meet. */
export interface Fx {
  precipitates: boolean;
  /** minutes from the ions meeting to the first solid */
  lag: number;
  /** minutes the solid takes to cloud the stock */
  cloud: number;
  /** minutes it takes to settle */
  settle: number;
  /** how dense the cloud gets, 0-1 */
  density: number;
  lamp: Lamp;
  /** the settled solid is drawn into the injector and blocks the filter and drippers */
  blocks: boolean;
  verdict: Verdict;
}
export const SEVERITY_FX: Record<string, Fx> = {
  Severe: { precipitates: true, lag: 0.5, cloud: 1.5, settle: 4, density: 1, lamp: "bad", blocks: true, verdict: "fail" },
  Caution: { precipitates: true, lag: 3, cloud: 4, settle: 6, density: 0.5, lamp: "warn", blocks: false, verdict: "risky" },
  Info: { precipitates: false, lag: 0, cloud: 0, settle: 0, density: 0, lamp: "ok", verdict: "viable", blocks: false },
};
/** A rule whose pH condition could not be checked (no pH given) is shown, not simulated. */
export const fxOf = (severity: string, conditional = false): Fx => (conditional ? SEVERITY_FX.Info! : SEVERITY_FX[severity] ?? SEVERITY_FX.Info!);

export const FILL = 2;
export const STIR_AFTER = 3;
export const EC_RAMP = 3;
export const MEET_AT = 0.25;
export const doseMinutes = (kg: number) => 0.5 + 0.02 * kg;
export const dissolveMinutes = (kg: number, gl: number) => (1 + 0.25 * kg) * (1 + Math.max(0, gl) / 250);

export interface LinePlan {
  product: string;
  label: string;
  kg: number;
  doseStart: number;
  doseEnd: number;
  dissolveStart: number;
  dissolveEnd: number;
  ions: string[];
}
export interface ClashPlan {
  scope: TankKey | "line";
  rule: string;
  ion_a: string;
  ion_b: string | null;
  symbol_a: string;
  symbol_b: string | null;
  severity: string;
  product_formed: string | null;
  effect: string;
  fx: Fx;
  /** when the two ions are both in solution */
  meet: number;
  onset: number;
  cloudEnd: number;
  settleEnd: number;
}
export interface TankPlan {
  key: TankKey;
  lines: LinePlan[];
  stirEnd: number;
  end: number;
  clashes: ClashPlan[];
  /** the rules triggered without a visible effect (info, or a pH that was not given) */
  notes: RuleHit[];
}
export interface MixEvent {
  t: number;
  label: string;
}
export interface Timeline {
  tanks: Record<TankKey, TankPlan>;
  /** injection starts */
  inject: number;
  ecReached: number;
  fieldEc: number;
  /** the line's own clashes (diluted, still over the rule's limit) */
  line: ClashPlan[];
  /** line rules that meet but stay dissolved */
  lineFine: LineHit[];
  /** severe solids carried from a tank into the filter: when the blockage starts and is complete */
  clog: { start: number; end: number } | null;
  duration: number;
  events: MixEvent[];
  empty: boolean;
}

const clashFrom = (scope: TankKey | "line", h: RuleHit | LineHit, meet: number): ClashPlan => {
  const fx = fxOf(h.severity, h.conditional);
  const onset = meet + fx.lag;
  const cloudEnd = onset + fx.cloud;
  return {
    scope, rule: h.rule, ion_a: h.ion_a, ion_b: h.ion_b, symbol_a: h.symbol_a, symbol_b: h.symbol_b, severity: h.severity,
    product_formed: h.product_formed, effect: h.effect, fx, meet, onset, cloudEnd, settleEnd: cloudEnd + fx.settle,
  };
};

function tankPlan(t: TankOut | undefined, key: TankKey, productIons: Record<string, string[]>): TankPlan {
  const lines: LinePlan[] = [];
  if (!t) return { key, lines, stirEnd: 0, end: 0, clashes: [], notes: [] };
  const gl = t.volume_l > 0 ? (t.kg_total * 1000) / t.volume_l : 0;
  let at = FILL;
  for (const p of t.products) {
    if (!p.mapped || !(p.kg > 0)) continue;
    const dose = doseMinutes(p.kg);
    lines.push({
      product: p.product, label: p.label, kg: p.kg, doseStart: at, doseEnd: at + dose, dissolveStart: at,
      dissolveEnd: at + dissolveMinutes(p.kg, gl), ions: productIons[p.product] ?? [],
    });
    at += dose;
  }
  const stirEnd = lines.length ? Math.max(...lines.map((l) => l.dissolveEnd)) + STIR_AFTER : 0;
  const meetOf = (products: string[]) => {
    const ls = lines.filter((l) => products.includes(l.product));
    if (!ls.length) return FILL;
    // the first of these products to reach a quarter dissolved
    return Math.min(...ls.map((l) => l.dissolveStart + MEET_AT * (l.dissolveEnd - l.dissolveStart)));
  };
  const clashes: ClashPlan[] = [];
  const notes: RuleHit[] = [];
  for (const h of t.rules) {
    const fx = fxOf(h.severity, h.conditional);
    if (!fx.precipitates) { notes.push(h); continue; }
    const meet = h.ion_b ? Math.max(meetOf(h.products_a), meetOf(h.products_b)) : meetOf(h.products_a);
    clashes.push(clashFrom(key, h, meet));
  }
  clashes.sort((a, b) => a.onset - b.onset);
  const end = Math.max(stirEnd, ...clashes.map((c) => c.settleEnd));
  return { key, lines, stirEnd, end, clashes, notes };
}

export function buildTimeline(result: MixResult | null, productIons: Record<string, string[]> = {}): Timeline {
  const byKey = (k: TankKey) => result?.tanks.find((t) => t.tank === k);
  const tanks = { A: tankPlan(byKey("A"), "A", productIons), B: tankPlan(byKey("B"), "B", productIons) };
  const empty = !tanks.A.lines.length && !tanks.B.lines.length;
  const inject = empty ? 0 : Math.max(tanks.A.end, tanks.B.end) + 0.5;
  const ecReached = inject + EC_RAMP;
  const lineHits = result?.field.rules ?? [];
  const line = empty ? [] : lineHits.filter((h) => h.clashes && fxOf(h.severity, h.conditional).precipitates)
    .map((h) => clashFrom("line", h, inject + 1));
  const lineFine = lineHits.filter((h) => !line.some((c) => c.rule === h.rule));
  const blocking = [tanks.A, tanks.B].some((p) => p.clashes.some((c) => c.fx.blocks));
  const lineBlocks = line.find((c) => c.fx.blocks);
  const clog = blocking
    ? { start: inject + 0.5, end: inject + 3.5 }
    : lineBlocks ? { start: lineBlocks.onset, end: lineBlocks.settleEnd } : null;
  const duration = empty ? 0 : Math.max(ecReached + 1, clog ? clog.end + 0.5 : 0, ...line.map((c) => c.settleEnd + 0.5));

  const events: MixEvent[] = [];
  if (!empty) {
    events.push({ t: 0, label: "Filling the tanks with water" });
    for (const p of [tanks.A, tanks.B]) {
      for (const l of p.lines) events.push({ t: l.doseStart, label: `Tank ${p.key}: dosing ${l.label}` });
      for (const c of p.clashes) events.push({ t: c.onset, label: `Tank ${p.key}: ${pairOf(c)} start to precipitate` });
      if (p.lines.length) events.push({ t: p.stirEnd, label: `Tank ${p.key} made up` });
    }
    events.push({ t: inject, label: "Injecting into the line" });
    events.push({ t: ecReached, label: "The EC cell reads the dripper EC" });
    for (const c of line) events.push({ t: c.onset, label: `In the line: ${pairOf(c)} precipitate` });
    events.push({ t: duration, label: "Done" });
  }
  events.sort((a, b) => a.t - b.t);
  return { tanks, inject, ecReached, fieldEc: result?.field.ec_ms ?? 0, line, lineFine, clog, duration, events, empty };
}

export const pairOf = (c: { symbol_a: string; symbol_b: string | null }) => (c.symbol_b ? `${c.symbol_a} and ${c.symbol_b}` : c.symbol_a);

// -- the state at a moment ----------------------------------------------------------------------------------------

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const progress = (t: number, a: number, b: number) => (b <= a ? (t >= b ? 1 : 0) : clamp01((t - a) / (b - a)));

export interface ClashState {
  plan: ClashPlan;
  /** 0-1: the ions drifting together (meet to onset) */
  approach: number;
  /** 0-1: the solid forming */
  cloud: number;
  /** 0-1: the solid settling */
  settle: number;
}
export interface TankState {
  /** 0-1 of the tank's working volume */
  fill: number;
  /** the line being poured, if any */
  dosing: LinePlan | null;
  /** each line's dissolved share, 0-1 */
  dissolved: number[];
  /** kg-weighted share of the tank dissolved */
  dissolvedAll: number;
  stirring: boolean;
  clashes: ClashState[];
  /** how cloudy the stock is, 0-1 */
  cloud: number;
  /** how much solid has settled, 0-1 */
  settled: number;
  lamp: Lamp;
  drawing: boolean;
}
export interface MixState {
  t: number;
  tanks: Record<TankKey, TankState>;
  injecting: boolean;
  ec: number;
  line: ClashState[];
  /** filter blockage, 0-1 */
  clog: number;
  /** how cloudy the water in the line is, 0-1 */
  lineCloud: number;
  message: string;
  done: boolean;
}

const clashState = (c: ClashPlan, t: number): ClashState => ({
  plan: c, approach: progress(t, c.meet, c.onset), cloud: progress(t, c.onset, c.cloudEnd), settle: progress(t, c.cloudEnd, c.settleEnd),
});
const LAMP_RANK: Record<Lamp, number> = { off: 0, ok: 1, warn: 2, bad: 3 };

function tankState(p: TankPlan, tl: Timeline, t: number): TankState {
  const has = p.lines.length > 0;
  const dissolved = p.lines.map((l) => progress(t, l.dissolveStart, l.dissolveEnd));
  const kg = p.lines.reduce((s, l) => s + l.kg, 0) || 1;
  const clashes = p.clashes.map((c) => clashState(c, t));
  let lamp: Lamp = has && t >= FILL ? "ok" : "off";
  let cloud = 0;
  let settled = 0;
  for (const c of clashes) {
    if (c.cloud > 0 && LAMP_RANK[c.plan.fx.lamp] > LAMP_RANK[lamp]) lamp = c.plan.fx.lamp;
    cloud = Math.max(cloud, c.plan.fx.density * c.cloud * (1 - 0.65 * c.settle));
    settled = Math.max(settled, c.plan.fx.density * c.settle);
  }
  return {
    fill: has ? progress(t, 0, FILL) : 0,
    dosing: p.lines.find((l) => t >= l.doseStart && t < l.doseEnd) ?? null,
    dissolved,
    dissolvedAll: p.lines.reduce((s, l, i) => s + l.kg * dissolved[i]!, 0) / kg,
    stirring: has && t >= FILL && t < p.stirEnd,
    clashes,
    cloud,
    settled,
    lamp,
    drawing: has && t >= tl.inject,
  };
}

const mmss = (min: number) => {
  const s = Math.max(0, Math.round(min * 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const clock = mmss;

export function stateAt(tl: Timeline, t: number): MixState {
  const tanks = { A: tankState(tl.tanks.A, tl, t), B: tankState(tl.tanks.B, tl, t) };
  const line = tl.line.map((c) => clashState(c, t));
  const injecting = !tl.empty && t >= tl.inject;
  const ec = injecting ? tl.fieldEc * progress(t, tl.inject, tl.ecReached) : 0;
  const clog = tl.clog ? progress(t, tl.clog.start, tl.clog.end) : 0;
  const lineCloud = Math.max(0, ...line.map((c) => c.plan.fx.density * c.cloud));
  const done = !tl.empty && t >= tl.duration - 1e-6;
  return { t, tanks, injecting, ec, line, clog, lineCloud, message: messageAt(tl, tanks, line, t, done), done };
}

function messageAt(tl: Timeline, tanks: Record<TankKey, TankState>, line: ClashState[], t: number, done: boolean): string {
  if (tl.empty) return "Add products to a tank to run the mix";
  if (done) return verdictOf(tl).text;
  const forming = [...(["A", "B"] as const).flatMap((k) => tanks[k].clashes.map((c) => ({ c, where: `Tank ${k}` }))),
    ...line.map((c) => ({ c, where: "Line" }))].filter(({ c }) => c.cloud > 0 && c.settle < 1);
  if (forming.length) {
    const { c, where } = forming[forming.length - 1]!;
    return `${where}: ${pairOf(c.plan)} ${c.cloud < 1 ? "precipitating" : "settling"}${c.plan.product_formed ? ` as ${c.plan.product_formed}` : ""}`;
  }
  if (t >= tl.inject) return t < tl.ecReached ? `Injecting at the set ratio · EC ${tl.fieldEc ? "rising" : "—"}` : "Both stocks in the line";
  if (t < FILL) return "Filling the tanks with water";
  const parts = (["A", "B"] as const).map((k) => {
    const s = tanks[k];
    const settled = s.clashes.find((c) => c.settle >= 1);
    if (settled) return `${k}: ${solidOf(settled.plan)} settled on the floor`;
    if (s.dosing) return `${k} dosing ${s.dosing.label}`;
    if (s.dissolvedAll < 1 && tl.tanks[k].lines.length) return `${k} dissolving ${Math.round(s.dissolvedAll * 100)}%`;
    if (s.stirring) return `${k} stirring`;
    return tl.tanks[k].lines.length ? `${k} ready` : `${k} empty`;
  });
  return parts.join(" · ");
}

export interface Outcome {
  verdict: Verdict;
  text: string;
  /** what failed first, and when (minutes) */
  first: ClashPlan | null;
  stages: { key: TankKey | "line"; verdict: Verdict; text: string }[];
}

const solidOf = (c: ClashPlan) => c.product_formed ?? c.effect;

/** The end of the run: viable, risky or not, and why, per stage. */
export function verdictOf(tl: Timeline): Outcome & { text: string } {
  if (tl.empty) return { verdict: "empty", text: "Nothing in the tanks yet", first: null, stages: [] };
  const all = [...tl.tanks.A.clashes, ...tl.tanks.B.clashes, ...tl.line].sort((a, b) => a.onset - b.onset);
  const fail = all.find((c) => c.fx.verdict === "fail");
  const risk = all.find((c) => c.fx.verdict === "risky");
  const stage = (key: TankKey | "line", cs: ClashPlan[], emptyText: string, fineText: string) => {
    const f = cs.find((c) => c.fx.verdict === "fail") ?? cs.find((c) => c.fx.verdict === "risky");
    if (!f) return { key, verdict: "viable" as Verdict, text: fineText || emptyText };
    const how = f.fx.verdict === "fail" ? "precipitate" : "may precipitate";
    return { key, verdict: f.fx.verdict, text: `${pairOf(f)} ${how} as ${solidOf(f)} after ${mmss(f.onset)}` };
  };
  const fine = tl.lineFine.filter((h) => !h.conditional && h.severity !== "Info");
  const lineFineText = fine.length
    ? `${pairOf(fine[0]!)} meet diluted and stay dissolved (${fine[0]!.ion_product.toFixed(2)} of a ${fine[0]!.limit} limit)`
    : `nothing meets that clashes; EC ${tl.fieldEc.toFixed(2)} mS/cm`;
  const tankText = (p: TankPlan) => (p.lines.length ? "everything dissolves and stays dissolved" : "nothing in it");
  const lineStage = stage("line", tl.line, "", lineFineText);
  // solids a severe clash left in a tank are drawn into the line and caught by the filter
  const carried = [tl.tanks.A, tl.tanks.B].flatMap((p) => p.clashes.filter((c) => c.fx.blocks));
  if (lineStage.verdict === "viable" && carried.length && tl.clog) {
    const c = carried[0]!;
    lineStage.verdict = "fail";
    lineStage.text = `${solidOf(c)} from tank ${c.scope} blocks the filter and drippers after ${mmss(tl.clog.start)}; ${lineFineText}`;
  }
  const stages = [
    stage("A", tl.tanks.A.clashes, "", tankText(tl.tanks.A)),
    stage("B", tl.tanks.B.clashes, "", tankText(tl.tanks.B)),
    lineStage,
  ];
  const where = (c: ClashPlan) => (c.scope === "line" ? "in the line" : `in tank ${c.scope}`);
  if (fail) return { verdict: "fail", first: fail, stages, text: `Not viable: ${pairOf(fail)} precipitate as ${solidOf(fail)} ${where(fail)} after ${mmss(fail.onset)}` };
  if (risk) return { verdict: "risky", first: risk, stages, text: `Risky: ${pairOf(risk)} may precipitate as ${solidOf(risk)} ${where(risk)} after ${mmss(risk.onset)}` };
  return { verdict: "viable", first: null, stages, text: `Viable: clear in both tanks and in the line, EC ${tl.fieldEc.toFixed(2)} mS/cm at the drippers` };
}

/** For the 3D view: where a rule is on the timeline (ions approaching, meeting, the solid settling), 0-1 each. */
export function clashClock(tl: Timeline, t: number, scope: TankKey | "line", rule: string): { approach: number; settle: number; meets: boolean } | null {
  const plan = scope === "line" ? tl.line.find((c) => c.rule === rule) : tl.tanks[scope].clashes.find((c) => c.rule === rule);
  if (plan) {
    const s = clashState(plan, t);
    return { approach: s.approach, settle: Math.max(s.cloud * 0.35, s.settle), meets: true };
  }
  // a pair that meets diluted in the line and stays apart
  if (scope === "line" && tl.lineFine.some((h) => h.rule === rule)) {
    return { approach: progress(t, tl.inject, tl.ecReached), settle: 0, meets: false };
  }
  return null;
}

// -- ions as dots in a tank ---------------------------------------------------------------------------------------

export interface Dot {
  ion: string;
  cation: boolean;
  /** minute it appears (its product dissolving) */
  appear: number;
  /** fixed scatter, each 0-1: angle across the seen half, radius, height in the stock, phase of its drift */
  seed: [number, number, number, number];
  /** index of the dot it meets when its rule precipitates, or -1 */
  partner: number;
  /** the clash it takes part in, if any */
  clash: ClashPlan | null;
}

const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * The ions of a tank as `n` dots, shared out by mmol/L (each ion at least one, a clashing ion at least three), each
 * appearing while its product dissolves. The dots of the tank's first precipitating two-ion rule are paired, so they
 * can drift together and fall out as one grain.
 */
export function dotsFor(t: TankOut | undefined, p: TankPlan, n = 28): Dot[] {
  if (!t || !p.lines.length) return [];
  const ions = t.ions.filter((i) => i.mmol_l > 0).slice(0, 8);
  const total = ions.reduce((s, i) => s + i.mmol_l, 0) || 1;
  const clash = p.clashes.find((c) => c.ion_b) ?? null;
  const counts = ions.map((i) => {
    const share = Math.max(1, Math.round((n * i.mmol_l) / total));
    return clash && (i.ion === clash.ion_a || i.ion === clash.ion_b) ? Math.max(3, share) : share;
  });
  const dots: Dot[] = [];
  ions.forEach((ion, j) => {
    const lines = p.lines.filter((l) => l.ions.includes(ion.ion));
    const from = lines.length ? lines : p.lines.slice(0, 1);
    for (let c = 0; c < counts[j]!; c++) {
      const i = dots.length;
      const l = from[c % from.length]!;
      const u = 0.05 + 0.9 * rnd(i, 7);
      dots.push({
        ion: ion.ion, cation: ion.charge > 0, appear: l.dissolveStart + u * (l.dissolveEnd - l.dissolveStart),
        seed: [rnd(i, 1), rnd(i, 2), rnd(i, 3), rnd(i, 4)], partner: -1, clash: null,
      });
    }
  });
  if (clash) {
    const a = dots.map((d, i) => (d.ion === clash.ion_a ? i : -1)).filter((i) => i >= 0);
    const b = dots.map((d, i) => (d.ion === clash.ion_b ? i : -1)).filter((i) => i >= 0);
    for (let k = 0; k < Math.min(a.length, b.length); k++) {
      dots[a[k]!]!.partner = b[k]!;
      dots[b[k]!]!.partner = a[k]!;
      dots[a[k]!]!.clash = clash;
      dots[b[k]!]!.clash = clash;
    }
  }
  return dots;
}
