/**
 * The A/B stock-tank rig, drawn and kept live. Static parts are built once (geometry.ts); what the mix changes
 * (level, tint, settled solids, the clash lamp, the ratio index, the EC display) re-renders when the mix does; what
 * moves (stirrer marks, injector rods, falling grains) is written onto refs from one frame loop, which runs only on
 * screen, only with a mix, and never under reduced motion.
 */
import * as React from "react";
import type { MixResult } from "@/lib/chem";
import { Dots, FaceText, Line, Solid } from "./kit/draw";
import { useInView, useLoop, useStillness } from "./kit/live";
import { iso } from "./kit/iso-kit";
import {
  FACING, HEADER, HEIGHT, INJECTORS, P, ROD_STROKE, SKID, SLUDGE_TOP, TANKS, TANK_GEOM, TANK_R, WIDTH,
  levelLine, liquidPatch, onCyl, ratioIndex, rodShift, sludgePatch, stirMark, tubeColumn, type TankKey,
} from "./geometry";
import { readoutOf, viewOf, type RigView } from "./model";
import "./rig.css";

const KEYS: TankKey[] = ["A", "B"];
const GRAINS = 30;
/** One injector stroke, seconds (the water motor's pace at a steady flow). */
const STROKE_S = 1.4;
const STIR_DEG_S = 150;

interface Grain { deg: number; top: number; speed: number; phase: number; r: number }

/** Grains of precipitate in the stock, each falling at its own pace to the settled layer. Fixed seeds: the same every render. */
function grainsFor(seed: number): Grain[] {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  return Array.from({ length: GRAINS }, () => ({
    deg: FACING - 72 + rnd() * 144, top: 0.35 + rnd() * 0.6, speed: 2.6 + rnd() * 4, phase: rnd(), r: 0.55 + rnd() * 0.5,
  }));
}
const GRAIN_SEEDS: Record<TankKey, Grain[]> = { A: grainsFor(7), B: grainsFor(19) };

/** Where a grain is at time t: on the inside of the front wall, falling from its start height to the settled layer. */
function grainAt(key: TankKey, g: Grain, level: number, t: number): [number, number, number] {
  const top = SLUDGE_TOP + (level - 3 - SLUDGE_TOP) * g.top;
  const span = Math.max(1, top - SLUDGE_TOP);
  const f = (g.phase + (t * g.speed) / span) % 1;
  const z = top - f * span;
  const alpha = Math.min(1, f / 0.15, (1 - f) / 0.2);
  const [x, y] = iso(onCyl(TANKS[key].cx, TANKS[key].cy, TANK_R - 0.4, g.deg, z), P);
  return [x, y, Math.max(0, alpha) * 0.85];
}

const n1 = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function Tank({ k, v, lit, grainRefs, stirRef }: {
  k: TankKey; v: RigView; lit: boolean;
  grainRefs: React.MutableRefObject<Record<TankKey, (SVGCircleElement | null)[]>>;
  stirRef: (el: SVGPathElement | null) => void;
}) {
  const g = TANK_GEOM[k];
  const t = v.tanks[k];
  const clash = t.severe.length > 0;
  const level = t.level;
  const inner = (
    <>
      {t.volume > 0 ? <path className="rig-liquid" d={liquidPatch(k, level)} style={{ opacity: t.tint }} /> : null}
      {clash ? <path className="rig-sludge" d={sludgePatch(k)} /> : null}
      {clash ? (
        <g>
          {GRAIN_SEEDS[k].map((gr, i) => {
            const [x, y, a] = grainAt(k, gr, level, 0);
            return <circle key={i} className="rig-grain" ref={(el) => { grainRefs.current[k][i] = el; }} cx={x} cy={y} r={gr.r} opacity={a} />;
          })}
        </g>
      ) : null}
      {t.volume > 0 ? <path className="rig-level" d={levelLine(k, level)} /> : null}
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
      <Solid paths={g.body} tone={lit ? "hi" : "mid"} crease="none" lit={lit} inner={inner} />
      {g.ports.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="none" />)}
      <Solid paths={g.tubeCaps[0]!} tone="mid" crease="faint" />
      <Solid paths={g.tube} tone="mid" crease="none" />
      {t.volume > 0 ? <Solid className="rig-column" paths={tubeColumn(k, level)} tone="faint" crease="none" /> : null}
      <Solid paths={g.tubeCaps[1]!} tone="mid" crease="faint" />
      <Solid paths={g.lid} tone="mid" crease="faint" />
      <Line d={g.lidRing} tone="faint" />
      <Dots points={g.bolts} size={0.45} tone="mid" />
      <Solid paths={g.hatch} tone="mid" crease="faint" />
      <Line d={g.hatchRing} tone="lo" />
      <Solid paths={g.hatchKnob} tone="mid" crease="none" />
      <Solid paths={g.mount} tone="mid" crease="faint" />
      <Dots points={g.mountScrews} size={0.45} tone="mid" />
      <Solid paths={g.motor} tone="mid" crease="none" />
      <Line d={g.finBand} tone="lo" />
      <Line d={g.fins} tone="lo" />
      <Line d={g.finBandTop} tone="lo" />
      <Solid paths={g.cap} tone="mid" crease="faint" />
      <path ref={stirRef} className="iso-line" data-tone="hi" d={stirMark(k, 30)} />
      <Solid paths={g.terminal} tone="mid" crease="faint" />
      <Dots points={g.terminalScrews} size={0.4} tone="mid" />
      <g className="rig-lamp" data-on={clash ? "" : undefined}><Solid paths={g.lamp} tone="mid" crease="none" /></g>
      <Solid paths={g.nipple} tone="mid" crease="none" />
      <Solid paths={g.valve} tone="mid" crease="faint" />
      <Solid paths={g.valveStem} tone="mid" crease="none" />
      <Solid paths={g.lever} tone="mid" crease="none" />
      <Solid paths={g.suction} tone="mid" crease="none" />
      {v.live && t.volume > 0 ? (
        <path className="rig-flow" d={g.suctionFlow} style={{ animationDuration: `${(1.2 * v.dilution) / 100}s` }} />
      ) : null}
    </g>
  );
}

function Injector({ k, v, rodRef }: { k: TankKey; v: RigView; rodRef: (el: SVGGElement | null) => void }) {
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
      <g ref={rodRef}>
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

function Header({ v }: { v: RigView }) {
  const H = HEADER;
  const ec = v.fieldEc === null ? "—" : n1(v.fieldEc);
  return (
    <g data-part="field">
      {H.postFeet.map((p, i) => <Solid key={i} paths={p} tone="lo" crease="faint" />)}
      <Dots points={H.postScrews} size={0.4} tone="mid" />
      {H.posts.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      {H.saddles.map((p, i) => <Solid key={i} paths={p} tone="mid" crease="faint" />)}
      <Solid paths={H.pipe} tone="mid" crease="none" />
      {v.live ? <path className="rig-water" d={H.flow} /> : null}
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
      <Solid paths={H.filter} tone="mid" crease="none" />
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
      <Line d={H.gaugeNeedle} tone="hi" />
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
  "Downstream of the injectors a pressure gauge and an EC and pH cell read the water going to the drippers.";

export function RigArt({ result, dilution }: { result: MixResult | null; dilution: number }) {
  const v = React.useMemo(() => viewOf(result, dilution), [result, dilution]);
  const [focus, setFocus] = React.useState<TankKey | null>(null);
  const still = useStillness();
  const stage = React.useRef<HTMLDivElement>(null);
  const inView = useInView(stage);
  const grainRefs = React.useRef<Record<TankKey, (SVGCircleElement | null)[]>>({ A: [], B: [] });
  const stirRefs = React.useRef<Record<TankKey, SVGPathElement | null>>({ A: null, B: null });
  const rodRefs = React.useRef<Record<TankKey, SVGGElement | null>>({ A: null, B: null });
  const vRef = React.useRef(v);
  vRef.current = v;

  useLoop((_dt, t) => {
    const cur = vRef.current;
    for (const k of KEYS) {
      const tank = cur.tanks[k];
      if (tank.volume > 0) stirRefs.current[k]?.setAttribute("d", stirMark(k, 30 + t * STIR_DEG_S * (k === "A" ? 1 : 1.13)));
      const dz = (ROD_STROKE * (1 - Math.cos((2 * Math.PI * t) / STROKE_S + (k === "B" ? 1.3 : 0)))) / 2;
      rodRefs.current[k]?.setAttribute("transform", rodShift(dz));
      if (tank.severe.length) {
        GRAIN_SEEDS[k].forEach((g, i) => {
          const el = grainRefs.current[k][i];
          if (!el) return;
          const [x, y, a] = grainAt(k, g, tank.level, t);
          el.setAttribute("cx", x.toFixed(1));
          el.setAttribute("cy", y.toFixed(1));
          el.setAttribute("opacity", a.toFixed(2));
        });
      }
    }
    return true;
  }, inView && !still && v.live);

  const pick = (el: EventTarget | null) => {
    const part = (el as Element | null)?.closest?.("[data-part]")?.getAttribute("data-part");
    setFocus(part === "A" || part === "B" ? part : null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Escape") return;
    e.preventDefault();
    if (e.key === "Escape") return setFocus(null);
    const order: (TankKey | null)[] = [null, "A", "B"];
    const i = order.indexOf(focus);
    setFocus(order[(i + (e.key === "ArrowRight" ? 1 : 2)) % 3] ?? null);
  };

  return (
    <div className="rig-plate" tabIndex={0} role="group" aria-label="Fertigation rig figure. Arrow keys read tank A, tank B or the field."
      onPointerOver={(e) => pick(e.target)} onPointerLeave={() => setFocus(null)} onKeyDown={onKey} onBlur={() => setFocus(null)}>
      <span className="rig-corner" data-corner="fig" aria-hidden>Fig 1</span>
      <span className="rig-corner" data-corner="title" aria-hidden>A/B stock tanks and injectors</span>
      <span className="rig-corner" data-corner="hint" aria-hidden>Point at a tank · ← → to step</span>
      <span className="rig-corner" data-corner="readout" aria-live="polite">{readoutOf(v, focus)}</span>
      <div ref={stage} data-still={still ? "" : undefined}>
        <svg className="iso-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={LABEL} focusable="false">
          {SKID_ART}
          {KEYS.map((k) => <Tank key={k} k={k} v={v} lit={focus === k} grainRefs={grainRefs} stirRef={(el) => { stirRefs.current[k] = el; }} />)}
          <Header v={v} />
          {KEYS.map((k) => <Injector key={k} k={k} v={v} rodRef={(el) => { rodRefs.current[k] = el; }} />)}
        </svg>
      </div>
    </div>
  );
}
