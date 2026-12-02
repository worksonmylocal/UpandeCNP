/**
 * The A/B stock-tank rig, drawn and driven by the mix simulation's clock. Static parts are built once (geometry.ts).
 * What the clock moves every frame (the stock's level and strength, the ions as dots, the clashing pairs meeting and
 * falling out, the cloud and the settled solid, the product poured through the hatch, the stirrer, the injector
 * rods, the filter filling with solids and the gauge) is written onto refs from the clock's subscription. Discrete
 * things (lamps, flows, the EC display, the readout) re-render at the clock's coarse pace.
 */
import * as React from "react";
import type { MixResult } from "@/lib/chem";
import { clock as mmss, dotsFor, progress, stateAt, type Dot, type MixState, type Timeline } from "@/lib/mixsim";
import type { MixClock } from "../useMixClock";
import { Dots, FaceText, Line, Solid } from "./kit/draw";
import { iso } from "./kit/iso-kit";
import {
  HEADER, HEIGHT, INJECTORS, P, ROD_STROKE, SKID, SLUDGE_TOP, TANK_GEOM, TANK_Z, WIDTH,
  filterClog, gaugeNeedle, hatchDrop, inStock, levelLine, liquidPatch, ratioIndex, rodShift, sludgeAt, stirMark, tubeColumn,
  type TankKey,
} from "./geometry";
import { viewOf, type RigView } from "./model";
import "./rig.css";

const KEYS: TankKey[] = ["A", "B"];
const DROPS = 7;
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);

interface TankRefs {
  liquid: SVGPathElement | null;
  cloud: SVGPathElement | null;
  level: SVGPathElement | null;
  sludge: SVGPathElement | null;
  stir: SVGPathElement | null;
  dots: (SVGCircleElement | null)[];
  drops: (SVGCircleElement | null)[];
  rod: SVGGElement | null;
}
const blankRefs = (): TankRefs => ({ liquid: null, cloud: null, level: null, sludge: null, stir: null, dots: [], drops: [], rod: null });

const levelAt = (v: RigView, k: TankKey, fill: number) => TANK_Z + 0.4 + (v.tanks[k].level - TANK_Z - 0.4) * fill;

/** Where a dot is at minute t: drifting with the stirrer, then (if its rule precipitates) meeting its partner and falling out. */
function dotAt(k: TankKey, dots: Dot[], i: number, level: number, t: number, stirring: boolean): { x: number; y: number; a: number; kind: string; r: number } {
  const d = dots[i]!;
  const drift = (seed: readonly number[]) => (stirring ? 9 : 3) * Math.sin(2 * Math.PI * (t * 0.35 + seed[3]!));
  const here = inStock(k, level, d.seed, drift(d.seed));
  const a0 = progress(t, d.appear, d.appear + 0.3);
  const kind = d.cation ? "cation" : "anion";
  if (!d.clash || d.partner < 0) {
    const [x, y] = iso(here, P);
    return { x, y, a: a0, kind, r: 1.5 };
  }
  const c = d.clash;
  const other = dots[d.partner]!;
  const there = inStock(k, level, other.seed, drift(other.seed));
  const mid: [number, number, number] = [(here[0] + there[0]) / 2, (here[1] + there[1]) / 2, (here[2] + there[2]) / 2];
  const ap = ease(progress(t, c.meet, c.onset));
  const formed = progress(t, c.onset, c.onset + Math.max(0.3, c.fx.cloud * 0.4));
  const fall = ease(progress(t, c.cloudEnd, c.settleEnd));
  const p: [number, number, number] = [here[0] + (mid[0] - here[0]) * ap, here[1] + (mid[1] - here[1]) * ap, here[2] + (mid[2] - here[2]) * ap];
  const lead = i < d.partner;
  if (formed > 0) {
    p[0] = mid[0]; p[1] = mid[1];
    p[2] = mid[2] + (SLUDGE_TOP + 0.8 - mid[2]) * fall;
  }
  const [x, y] = iso(p, P);
  if (!lead) return { x, y, a: a0 * (1 - formed), kind, r: 1.5 };
  return { x, y, a: a0, kind: formed > 0.5 ? "solid" : kind, r: 1.5 + 0.9 * formed };
}

function Tank({ k, v, s, refs, dots }: { k: TankKey; v: RigView; s: MixState; refs: TankRefs; dots: Dot[] }) {
  const g = TANK_GEOM[k];
  const ts = s.tanks[k];
  const level = levelAt(v, k, ts.fill);
  const inner = (
    <>
      <path ref={(el) => { refs.liquid = el; }} className="rig-liquid" d={liquidPatch(k, level)} opacity={0} />
      <path ref={(el) => { refs.cloud = el; }} className="rig-cloud" d={liquidPatch(k, level)} opacity={0} />
      <path ref={(el) => { refs.sludge = el; }} className="rig-sludge" d={sludgeAt(k, 0)} opacity={0} />
      <g>
        {dots.map((d, i) => (
          <circle key={i} ref={(el) => { refs.dots[i] = el; }} className="rig-ion" data-kind={d.cation ? "cation" : "anion"} r={1.5} opacity={0} />
        ))}
      </g>
      <g>
        {Array.from({ length: DROPS }, (_, i) => <circle key={i} ref={(el) => { refs.drops[i] = el; }} className="rig-drop" r={1.1} opacity={0} />)}
      </g>
      <path ref={(el) => { refs.level = el; }} className="rig-level" d={levelLine(k, level)} opacity={0} />
      <Line d={g.hoops} tone="faint" />
      <Line d={g.footHoop} tone="faint" />
      <Line d={g.scaleRule} tone="lo" />
      <Line d={g.ticksMinor} tone="lo" />
      <Line d={g.ticksMajor} tone="mid" />
    </>
  );
  return (
    <g data-part={k}>
      <Solid paths={g.plinth} tone="mid" crease="faint" />
      <Solid paths={g.body} tone="mid" crease="none" inner={inner} />
      {g.ports.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="none" />)}
      <Solid paths={g.tubeCaps[0]!} tone="mid" crease="faint" />
      <Solid paths={g.tube} tone="mid" crease="none" />
      {ts.fill > 0.02 ? <Solid className="rig-column" paths={tubeColumn(k, level)} tone="faint" crease="none" /> : null}
      <Solid paths={g.tubeCaps[1]!} tone="mid" crease="faint" />
      <Solid paths={g.lid} tone="mid" crease="faint" />
      <Line d={g.lidRing} tone="faint" />
      <Dots points={g.bolts} size={0.45} tone="mid" />
      <g className="rig-hatch" data-open={ts.dosing ? "" : undefined}><Solid paths={g.hatch} tone="mid" crease="faint" /></g>
      <Line d={g.hatchRing} tone="lo" />
      <Solid paths={g.hatchKnob} tone="mid" crease="none" />
      <Solid paths={g.mount} tone="mid" crease="faint" />
      <Dots points={g.mountScrews} size={0.45} tone="mid" />
      <Solid paths={g.motor} tone="mid" crease="none" />
      <Line d={g.finBand} tone="lo" />
      <Line d={g.fins} tone="lo" />
      <Line d={g.finBandTop} tone="lo" />
      <Solid paths={g.cap} tone="mid" crease="faint" />
      <path ref={(el) => { refs.stir = el; }} className="iso-line" data-tone="hi" d={stirMark(k, 30)} />
      <Solid paths={g.terminal} tone="mid" crease="faint" />
      <Dots points={g.terminalScrews} size={0.4} tone="mid" />
      <g className="rig-lamp" data-state={ts.lamp}>
        <circle className="rig-glow" cx={g.lampAt[0]} cy={g.lampAt[1]} r={4.2} />
        <Solid paths={g.lamp} tone="mid" crease="none" />
      </g>
      <Solid paths={g.nipple} tone="mid" crease="none" />
      <Solid paths={g.valve} tone="mid" crease="faint" />
      <Solid paths={g.valveStem} tone="mid" crease="none" />
      <Solid paths={g.lever} tone="mid" crease="none" />
      <Solid paths={g.suction} tone="mid" crease="none" />
      {ts.drawing && !s.done ? (
        <path className="rig-flow" data-solids={ts.settled > 0.3 ? "" : undefined} d={g.suctionFlow} style={{ animationDuration: `${(1.2 * v.dilution) / 100}s` }} />
      ) : null}
    </g>
  );
}

function Injector({ k, v, refs }: { k: TankKey; v: RigView; refs: TankRefs }) {
  const j = INJECTORS[k];
  return (
    <g data-part={k}>
      <Solid paths={j.port} tone="mid" crease="none" />
      <Solid paths={j.portNut} tone="mid" crease="faint" />
      <Solid paths={j.foot} tone="mid" crease="faint" />
      <Dots points={j.footScrews} size={0.4} tone="mid" />
      <Solid paths={j.dose} tone="mid" crease="none" />
      <Line d={j.scaleBase} tone="lo" />
      <Line d={j.ratioMinor} tone="lo" />
      <Line d={j.ratioMajor} tone="mid" />
      <Solid paths={j.sleeve} tone="mid" crease="faint" />
      <Line d={j.sleeveRibs} tone="faint" />
      <Line d={ratioIndex(k, v.dilution)} tone="lit" />
      {j.stubs.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="none" />)}
      {j.unions.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      <Solid paths={j.bellClamp} tone="mid" crease="faint" />
      <Solid paths={j.bell} tone="mid" crease="none" />
      <Line d={j.bellBands} tone="faint" />
      <g ref={(el) => { refs.rod = el; }}>
        <Solid paths={j.rod} tone="mid" crease="none" />
        <Solid paths={j.rodCap} tone="hi" crease="none" />
      </g>
      <Solid paths={j.dome} tone="mid" crease="faint" />
      <Solid paths={j.gland} tone="mid" crease="none" />
    </g>
  );
}

const SKID_ART = (
  <g key="skid">
    <path className="iso-halo" d={SKID.halo} />
    {SKID.feet.map((p, i) => <Solid key={i} paths={p} tone="lo" crease="none" />)}
    {SKID.runners.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
    <Line d={SKID.pockets} tone="lo" />
    <Solid paths={SKID.plate} tone="mid" crease="faint" />
    <Line d={SKID.groove} tone="faint" />
    <Dots points={SKID.screws} size={0.5} tone="mid" />
    <Solid paths={SKID.nameplate} tone="lo" crease="none" />
    <Line d={SKID.nameRule} tone="lo" free />
    <Dots points={SKID.nameScrews} size={0.4} tone="mid" />
  </g>
);

const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function Header({ s, clogRef, needleRef }: {
  s: MixState; clogRef: (el: SVGPathElement | null) => void; needleRef: (el: SVGPathElement | null) => void;
}) {
  const H = HEADER;
  const ec = s.injecting ? n1(s.ec) : "—";
  return (
    <g data-part="field">
      {H.postFeet.map((p, i) => <Solid key={i} paths={p} tone="lo" crease="faint" />)}
      <Dots points={H.postScrews} size={0.4} tone="mid" />
      {H.posts.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      {H.saddles.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      <Solid paths={H.pipe} tone="mid" crease="none" />
      {s.injecting ? <path className="rig-water" data-cloud={s.lineCloud > 0.15 ? "" : undefined} data-stopped={s.done ? "" : undefined} d={H.flow} /> : null}
      {H.clamps.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="none" />)}
      <Dots points={H.clampBolts} size={0.5} tone="mid" />
      <Solid paths={H.inlet} tone="mid" crease="faint" />
      <Dots points={H.inletBolts} size={0.5} tone="mid" />
      <Solid paths={H.valve} tone="mid" crease="faint" />
      <Dots points={H.valveBolts} size={0.45} tone="mid" />
      <Solid paths={H.bonnet} tone="mid" crease="faint" />
      <Solid paths={H.stem} tone="mid" crease="none" />
      <Solid paths={H.wheel} tone="mid" crease="faint" />
      <Line d={H.wheelKnurl} tone="faint" />
      <Line d={H.wheelRim} tone="lo" />
      <Line d={H.spokes} tone="mid" />
      <Solid paths={H.hub} tone="mid" crease="none" />
      <Solid paths={H.filterTee} tone="mid" crease="none" />
      <Solid paths={H.filter} tone="mid" crease="none" inner={<path ref={clogRef} className="rig-clog" d={filterClog(0)} opacity={0} />} />
      <Line d={H.filterSeams} tone="faint" />
      <Solid paths={H.filterBand} tone="mid" crease="faint" />
      <Solid paths={H.filterBandBolt} tone="mid" crease="none" />
      <Solid paths={H.filterCap} tone="mid" crease="faint" />
      <Solid paths={H.bleed} tone="mid" crease="none" />
      <Solid paths={H.gaugeStem} tone="mid" crease="none" />
      <Solid paths={H.gaugeHex} tone="mid" crease="faint" />
      <Solid paths={H.gauge} tone="mid" crease="faint" />
      <Line d={H.gaugeBezel} tone="lo" />
      <Line d={H.gaugeMinor} tone="lo" />
      <Line d={H.gaugeMajor} tone="mid" />
      <path ref={needleRef} className="iso-line" data-tone="hi" d={gaugeNeedle(0.42)} />
      <Dots points={[H.gaugeHub]} size={0.6} tone="hi" />
      <Solid paths={H.sensor} tone="mid" crease="faint" />
      <Line d={H.sensorSeam} tone="faint" />
      <path className="rig-display" d={H.display} />
      <FaceText transform={H.displayLabel} size={3} className="rig-display-unit">EC</FaceText>
      <FaceText transform={H.displayText} size={5.2} anchor="end" className="rig-display-text">{ec}</FaceText>
      <FaceText transform={H.displayUnit} size={2.4} anchor="end" className="rig-display-unit">mS/cm</FaceText>
      <Dots points={H.sensorScrews} size={0.4} tone="mid" />
      {H.glands.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      {H.probes.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="none" />)}
      {H.probeCaps.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      <Solid paths={H.outlet} tone="mid" crease="faint" />
      <Dots points={H.outletBolts} size={0.5} tone="mid" />
    </g>
  );
}

const LABEL =
  "A fertigation skid: two stock tanks, A and B, each with a stirrer on its lid, a level sight tube and an outlet valve. " +
  "Each tank's outlet feeds its own proportional injector, which doses the stock into the irrigation header at the set ratio. " +
  "Downstream of the injectors a disc filter, a pressure gauge and an EC and pH cell read the water going to the drippers.";

export function RigArt({ result, dilution, tl, clock }: { result: MixResult | null; dilution: number; tl: Timeline; clock: MixClock }) {
  const v = React.useMemo(() => viewOf(result, dilution), [result, dilution]);
  const s = React.useMemo(() => stateAt(tl, clock.t), [tl, clock.t]);
  const dots = React.useMemo(() => ({
    A: dotsFor(result?.tanks.find((x) => x.tank === "A"), tl.tanks.A),
    B: dotsFor(result?.tanks.find((x) => x.tank === "B"), tl.tanks.B),
  }), [result, tl]);
  const refs = React.useRef<Record<TankKey, TankRefs>>({ A: blankRefs(), B: blankRefs() });
  const clog = React.useRef<SVGPathElement | null>(null);
  const needle = React.useRef<SVGPathElement | null>(null);
  const live = React.useRef({ v, tl, dots });
  live.current = { v, tl, dots };

  const paint = React.useCallback((t: number) => {
    const { v: view, tl: line, dots: ds } = live.current;
    const st = stateAt(line, t);
    for (const k of KEYS) {
      const r = refs.current[k];
      const ts = st.tanks[k];
      const level = levelAt(view, k, ts.fill);
      const wet = ts.fill > 0.01;
      const liquid = wet ? liquidPatch(k, level) : "";
      const tint = view.tanks[k].tint;
      r.liquid?.setAttribute("d", liquid);
      r.liquid?.setAttribute("opacity", wet ? (0.07 + Math.max(0, tint - 0.07) * ts.dissolvedAll).toFixed(3) : "0");
      r.cloud?.setAttribute("d", liquid);
      r.cloud?.setAttribute("opacity", wet ? (ts.cloud * 0.62).toFixed(3) : "0");
      r.level?.setAttribute("d", wet ? levelLine(k, level) : "");
      r.level?.setAttribute("opacity", wet ? "1" : "0");
      r.sludge?.setAttribute("d", sludgeAt(k, ts.settled));
      r.sludge?.setAttribute("opacity", ts.settled > 0.01 ? "0.9" : "0");
      if (ts.stirring) r.stir?.setAttribute("d", stirMark(k, 30 + t * 220 * (k === "A" ? 1 : 1.13)));
      ds[k].forEach((_, i) => {
        const el = r.dots[i];
        if (!el) return;
        const p = dotAt(k, ds[k], i, level, t, ts.stirring);
        el.setAttribute("cx", p.x.toFixed(2));
        el.setAttribute("cy", p.y.toFixed(2));
        el.setAttribute("r", p.r.toFixed(2));
        el.setAttribute("opacity", (p.a * 0.95).toFixed(2));
        el.setAttribute("data-kind", p.kind);
      });
      const dose = ts.dosing;
      const share = dose ? progress(t, dose.doseStart, dose.doseEnd) : 0;
      r.drops.forEach((el, i) => {
        if (!el) return;
        if (!dose) { el.setAttribute("opacity", "0"); return; }
        const f = (share * 5 + i / DROPS) % 1;
        const [x, y] = iso(hatchDrop(k, f, level, ((i * 37) % DROPS) / DROPS - 0.5), P);
        el.setAttribute("cx", x.toFixed(2));
        el.setAttribute("cy", y.toFixed(2));
        el.setAttribute("opacity", Math.min(1, f / 0.1, (1 - f) / 0.15).toFixed(2));
      });
      const dz = st.injecting && !st.done ? (ROD_STROKE * (1 - Math.cos(2 * Math.PI * t * 1.2 + (k === "B" ? 1.3 : 0)))) / 2 : 0;
      r.rod?.setAttribute("transform", rodShift(dz));
    }
    clog.current?.setAttribute("d", filterClog(st.clog));
    clog.current?.setAttribute("opacity", st.clog > 0.01 ? "0.8" : "0");
    needle.current?.setAttribute("d", gaugeNeedle(0.42 + 0.46 * st.clog));
  }, []);

  React.useEffect(() => clock.subscribe(paint), [clock.subscribe, paint]); // eslint-disable-line react-hooks/exhaustive-deps
  // a re-render rebuilds the refs' starting attributes: paint them again at the current time
  React.useLayoutEffect(() => { paint(clock.tRef.current); });

  return (
    <div className="rig-plate" role="group" aria-label="Fertigation rig figure, driven by the mix simulation">
      <span className="rig-corner" data-corner="fig" aria-hidden>Fig 1</span>
      <span className="rig-corner" data-corner="title" aria-hidden>Making up the A/B stock tanks</span>
      <span className="rig-corner" data-corner="hint" aria-hidden>{tl.empty ? "Add products to run the mix" : `${mmss(clock.t)} of ${mmss(tl.duration)}`}</span>
      <span className="rig-corner" data-corner="readout" data-verdict={s.done ? verdictTone(s) : undefined}>{s.message}</span>
      <div data-still={clock.still ? "" : undefined}>
        <svg className="iso-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={LABEL} focusable="false">
          {SKID_ART}
          {KEYS.map((k) => <Tank key={k} k={k} v={v} s={s} refs={refs.current[k]} dots={dots[k]} />)}
          <Header s={s} clogRef={(el) => { clog.current = el; }} needleRef={(el) => { needle.current = el; }} />
          {KEYS.map((k) => <Injector key={k} k={k} v={v} refs={refs.current[k]} />)}
        </svg>
      </div>
    </div>
  );
}

function verdictTone(s: MixState): string {
  if (s.message.startsWith("Not viable")) return "fail";
  if (s.message.startsWith("Risky")) return "risky";
  if (s.message.startsWith("Viable")) return "viable";
  return "";
}

