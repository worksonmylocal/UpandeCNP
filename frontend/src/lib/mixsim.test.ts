import { describe, expect, it } from "vitest";
import type { LineHit, MixResult, RuleHit, TankOut } from "@/lib/chem";
import {
  FILL, SEVERITY_FX, buildTimeline, clashClock, dissolveMinutes, doseMinutes, dotsFor, stateAt, verdictOf,
} from "@/lib/mixsim";

const ion = (name: string, charge: number, mmol: number) => ({ ion: name, symbol: name, charge, mmol_l: mmol, meq_l: mmol * Math.abs(charge), g_l: 0 });
const hit = (severity: RuleHit["severity"], extra: Partial<RuleHit> = {}): RuleHit => ({
  rule: `R ${severity}`, ion_a: "ca", ion_b: "so4", symbol_a: "Ca", symbol_b: "SO4", effect: "settles", severity, advice: null,
  product_formed: "solid", conditional: false, ph_note: null, products_a: ["cn"], products_b: ["sop"], ...extra,
});
const tank = (key: "A" | "B", products: [string, number][], rules: RuleHit[] = [], ions = [ion("ca", 2, 150), ion("so4", -2, 57)]): TankOut => ({
  tank: key, volume_l: 1000, ph: null, kg_total: products.reduce((s, [, kg]) => s + kg, 0),
  products: products.map(([p, kg]) => ({ product: p, label: p.toUpperCase(), kg, mapped: true })), ions, ec_ms: 30, rules,
});
const mix = (A: TankOut, B: TankOut, line: LineHit[] = []): MixResult => ({
  tanks: [A, B], field: { dilution: 100, ions: [], ec_ms: 1.8, rules: line },
  split: { A: [], B: [], moves: [], clashes_now: 0, clashes_after: 0, remaining: [] }, unmapped: [], products: [],
});
const ions = { cn: ["ca", "no3"], sop: ["k", "so4"] };

describe("timeline", () => {
  it("doses in turn and dissolves by kg and strength", () => {
    const tl = buildTimeline(mix(tank("A", [["cn", 25], ["sop", 10]]), tank("B", [], [], [])), ions);
    const [cn, sop] = tl.tanks.A.lines;
    expect(cn!.doseStart).toBe(FILL);
    expect(sop!.doseStart).toBeCloseTo(FILL + doseMinutes(25));
    expect(cn!.dissolveEnd - cn!.dissolveStart).toBeCloseTo(dissolveMinutes(25, 35));
    expect(dissolveMinutes(25, 250)).toBeGreaterThan(dissolveMinutes(25, 0));
    expect(tl.inject).toBeGreaterThan(tl.tanks.A.stirEnd);
    expect(tl.duration).toBeGreaterThan(tl.ecReached);
  });

  it("a severe clash fails, sooner than a caution, and blocks the filter", () => {
    const severe = buildTimeline(mix(tank("A", [["cn", 25], ["sop", 10]], [hit("Severe")]), tank("B", [], [], [])), ions);
    const caution = buildTimeline(mix(tank("A", [["cn", 25], ["sop", 10]], [hit("Caution")]), tank("B", [], [], [])), ions);
    const s = severe.tanks.A.clashes[0]!;
    const c = caution.tanks.A.clashes[0]!;
    expect(s.onset - s.meet).toBe(SEVERITY_FX.Severe!.lag);
    expect(s.onset).toBeLessThan(c.onset);
    expect(severe.clog).not.toBeNull();
    expect(caution.clog).toBeNull();
    const v = verdictOf(severe);
    expect(v.verdict).toBe("fail");
    expect(v.text).toMatch(/^Not viable: Ca and SO4 precipitate as solid in tank A after \d+:\d\d$/);
    expect(verdictOf(caution).verdict).toBe("risky");
    // the state over time: clear, then the lamp goes red and the stock clouds, then it settles
    expect(stateAt(severe, s.meet).tanks.A.lamp).toBe("ok");
    expect(stateAt(severe, s.cloudEnd).tanks.A.lamp).toBe("bad");
    expect(stateAt(severe, s.cloudEnd).tanks.A.cloud).toBeCloseTo(1);
    expect(stateAt(severe, s.settleEnd).tanks.A.settled).toBeCloseTo(1);
    expect(stateAt(severe, severe.duration).clog).toBe(1);
    expect(stateAt(severe, severe.duration).done).toBe(true);
  });

  it("info and pH-conditional rules are noted, not simulated", () => {
    const tl = buildTimeline(mix(tank("A", [["cn", 5]], [hit("Info"), hit("Severe", { rule: "pH", conditional: true })]), tank("B", [], [], [])), ions);
    expect(tl.tanks.A.clashes).toEqual([]);
    expect(tl.tanks.A.notes).toHaveLength(2);
    expect(verdictOf(tl).verdict).toBe("viable");
  });

  it("split tanks are viable; the line check decides what happens diluted", () => {
    const A = tank("A", [["cn", 25]], [], [ion("ca", 2, 150)]);
    const B = tank("B", [["sop", 10]], [], [ion("so4", -2, 57)]);
    const fine: LineHit = { ...hit("Severe"), mmol_a: 1.5, mmol_b: 0.57, ion_product: 0.86, limit: 50, clashes: false } as LineHit;
    const ok = buildTimeline(mix(A, B, [fine]), ions);
    expect(ok.line).toEqual([]);
    const v = verdictOf(ok);
    expect(v.verdict).toBe("viable");
    expect(v.stages.find((s) => s.key === "line")!.text).toContain("stay dissolved");
    expect(stateAt(ok, ok.ecReached).ec).toBeCloseTo(1.8);
    expect(stateAt(ok, ok.inject).ec).toBe(0);
    expect(clashClock(ok, ok.ecReached, "line", fine.rule)).toEqual({ approach: 1, settle: 0, meets: false });

    const over = buildTimeline(mix(A, B, [{ ...fine, ion_product: 90, clashes: true }]), ions);
    expect(over.line).toHaveLength(1);
    expect(over.line[0]!.onset).toBeGreaterThan(over.inject);
    expect(verdictOf(over).text).toContain("in the line");
  });

  it("an empty mix has nothing to run", () => {
    const tl = buildTimeline(null);
    expect(tl.empty).toBe(true);
    expect(tl.duration).toBe(0);
    expect(verdictOf(tl).verdict).toBe("empty");
  });
});

describe("dots", () => {
  it("shares dots by mmol, pairs the clashing ions and has them appear while their product dissolves", () => {
    const A = tank("A", [["cn", 25], ["sop", 10]], [hit("Severe")], [ion("ca", 2, 150), ion("no3", -1, 300), ion("k", 1, 114), ion("so4", -2, 57)]);
    const tl = buildTimeline(mix(A, tank("B", [], [], [])), ions);
    const dots = dotsFor(A, tl.tanks.A);
    const ca = dots.filter((d) => d.ion === "ca");
    const so4 = dots.filter((d) => d.ion === "so4");
    expect(so4.length).toBeGreaterThanOrEqual(3);
    const paired = dots.filter((d) => d.partner >= 0);
    expect(paired.length).toBe(2 * Math.min(ca.length, so4.length));
    for (const d of paired) expect(dots[d.partner]!.partner).toBe(dots.indexOf(d));
    const sopLine = tl.tanks.A.lines[1]!;
    for (const d of so4) {
      expect(d.appear).toBeGreaterThanOrEqual(sopLine.dissolveStart);
      expect(d.appear).toBeLessThanOrEqual(sopLine.dissolveEnd);
    }
  });
});
