import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { getCompound, type Compound } from "@/lib/chem";
import { clashClock, type Timeline } from "@/lib/mixsim";
import { isError } from "@/lib/frappe";
import {
  cssVar, hasWebGL, load3Dmol, placeModel, prefersReducedMotion, styleSpec, type GLModel, type GLViewer,
} from "@/lib/mol";

const cache = new Map<string, Promise<Compound | null>>();
export function compoundOnce(name: string): Promise<Compound | null> {
  if (!cache.has(name)) cache.set(name, getCompound(name).then((r) => (isError(r) ? null : r)));
  return cache.get(name)!;
}

// The loop, in seconds: the two ions drift together, meet, and the solid that forms settles out.
const APPROACH = 1.8;
const SETTLE = 2.6;
const HOLD = 1.2;
const LOOP = APPROACH + SETTLE + HOLD;
const FAR = 5;
const NEAR = 2.3;
const GRAINS = 22;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A pseudo-random but fixed scatter for the grains, so every loop looks the same. */
const grains = Array.from({ length: GRAINS }, (_, i) => {
  const r = (k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  return { x: (r(1) - 0.5) * 3.2, z: (r(2) - 0.5) * 3.2, y0: (r(3) - 0.5) * 1.2, delay: r(4) * 0.9, size: 0.16 + r(5) * 0.16 };
});

/**
 * Two ions that clash, side by side in 3D, and what happens when they meet: they come together and the solid
 * they form settles out as grains. A rule about one ion alone (a chelate above a pH) shows that ion and what it
 * falls out as. Still under reduced motion (the meeting is drawn at its end), and paused when offscreen.
 */
/** What the stage needs of a rule (a tank's hit or the line's). */
export interface StageHit {
  rule: string;
  ion_a: string;
  ion_b: string | null;
  symbol_a: string;
  symbol_b: string | null;
  product_formed: string | null;
  effect: string;
}
/** Follow the mix simulation instead of looping: the ions approach, meet and settle as the rig's timeline reaches the rule. */
export interface StageSync {
  tl: Timeline;
  scope: "A" | "B" | "line";
  subscribe: (fn: (t: number) => void) => () => void;
}

export function ClashStage({ hit, sync, compact = false }: { hit: StageHit; sync?: StageSync; compact?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<GLViewer | null>(null);
  const [parts, setParts] = useState<{ a: Compound | null; b: Compound | null; formed: Compound | null } | null>(null);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let gone = false;
    setParts(null);
    void Promise.all([
      compoundOnce(hit.ion_a),
      hit.ion_b ? compoundOnce(hit.ion_b) : Promise.resolve(null),
      hit.product_formed ? compoundOnce(hit.product_formed) : Promise.resolve(null),
    ]).then(([a, b, formed]) => { if (!gone) setParts({ a, b, formed }); });
    return () => { gone = true; };
  }, [hit.ion_a, hit.ion_b, hit.product_formed]);

  useEffect(() => {
    if (!parts || !host.current) return;
    if (!hasWebGL()) { setFailed(true); return; }
    let gone = false;
    let raf = 0;
    let visible = true;
    let unsub = () => {};
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(host.current);
    void load3Dmol().then((mol) => {
      if (gone || !host.current) return;
      if (!viewer.current) viewer.current = mol.createViewer(host.current, { backgroundColor: cssVar("--sd-card", "#ffffff"), antialias: true } as never);
      const v = viewer.current;
      v.removeAllModels();
      v.removeAllShapes();
      // the left and right structures: ion A and ion B, or ion A and what it falls out as
      const left = parts.a?.sdf;
      const right = (parts.b ?? parts.formed)?.sdf;
      const pair = !!parts.b;
      const models: { m: GLModel; base: { x: number; y: number; z: number }[]; side: number }[] = [];
      for (const [sdf, side] of [[left, -1], [right, 1]] as const) {
        if (!sdf) continue;
        const m = placeModel(v, sdf, [0, 0, 0], "stick");
        const atoms = m.selectedAtoms({});
        models.push({ m, side, base: atoms.map((a) => ({ x: a.x ?? 0, y: a.y ?? 0, z: a.z ?? 0 })) });
      }
      const single = (m: GLModel) => m.selectedAtoms({}).length === 1;
      const grainColor = cssVar("--sd-quiet", "#8a8780");
      const settles = !!hit.product_formed;

      /** approach 0-1 (the ions drifting together), settle 0-1 (the solid falling out); `meets`: false for a pair that stays apart */
      const drawAt = (approach: number, settle: number, meets = true) => {
        const meet = pair ? ease(Math.min(Math.max(approach, 0), 1)) : 0;
        const near = meets ? NEAR : NEAR * 1.9;
        const gap = pair ? FAR + (near - FAR) * meet : FAR * 0.8;
        for (const { m, base, side } of models) {
          m.selectedAtoms({}).forEach((a, i) => { a.x = base[i].x + side * gap; a.y = base[i].y; a.z = base[i].z; });
          m.setStyle({}, styleSpec("stick", single(m)));
        }
        v.removeAllShapes();
        if (settles && meets) {
          const s = settle * SETTLE;
          for (const g of grains) {
            const k = Math.min(Math.max((s - g.delay) / (SETTLE - 0.9), 0), 1);
            if (k <= 0) continue;
            const fall = ease(k);
            v.addSphere({
              center: { x: g.x * (pair ? 1 : 0.7), y: g.y0 - 0.3 - fall * (compact ? 2.3 : 4.2), z: g.z },
              radius: g.size * Math.min(1, k * 3), color: grainColor, opacity: 0.35 + 0.6 * Math.min(1, k * 2),
            } as never);
          }
        }
        v.render();
      };
      // the free-running loop, in seconds
      const draw = (t: number) => drawAt(pair ? t / APPROACH : 1, Math.max(0, t - (pair ? APPROACH * 0.85 : 0.2)) / SETTLE);

      v.resize();
      // frame the whole meeting (both ions far apart and the grains below), then hold the camera there
      draw(0);
      v.zoomTo();
      v.zoom(compact ? (pair ? 1.05 : 0.95) : pair ? 1.35 : 1.1);
      if (sync) {
        let last = "";
        unsub = sync.subscribe((t) => {
          if (gone) return;
          const c = clashClock(sync.tl, t, sync.scope, hit.rule);
          const a = c ? c.approach : 1;
          const st = c ? c.settle : 1;
          const key = `${a.toFixed(3)}:${st.toFixed(3)}:${c?.meets}`;
          if (key === last) return;
          last = key;
          drawAt(a, st, c ? c.meets : true);
        });
        return;
      }
      if (!playing) {
        draw(LOOP - HOLD);
        return;
      }
      const start = performance.now();
      const tick = (now: number) => {
        if (gone) return;
        if (visible && !document.hidden) draw(((now - start) / 1000) % LOOP);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    return () => { gone = true; cancelAnimationFrame(raf); io.disconnect(); unsub(); };
  }, [parts, playing, compact, hit.product_formed, hit.rule, sync?.tl, sync?.scope, sync?.subscribe]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = host.current;
    return () => { viewer.current?.clear(); viewer.current = null; if (el) el.innerHTML = ""; };
  }, []);

  const sa = hit.symbol_a;
  const sb = hit.symbol_b ?? parts?.formed?.display_formula ?? hit.product_formed ?? "";
  const formed = parts?.formed;
  return (
    <figure className="flex min-w-0 flex-col gap-2" aria-label={`${hit.rule}: ${hit.effect}`}>
      <div className={`relative ${compact ? "h-[210px]" : "h-[240px] sm:h-[280px]"} overflow-hidden rounded-[var(--sd-radius-lg)] bg-[var(--sd-card)] shadow-[var(--sd-shadow-inset)]`}>
        <div ref={host} role="img" aria-label={`${sa} and ${sb} in 3D${hit.product_formed ? `, forming ${hit.product_formed}` : ""}`} className="absolute inset-0 touch-none" />
        {failed && <p className="absolute inset-0 grid place-items-center p-6 text-center text-[13px] text-[var(--sd-muted)]">3D needs WebGL, which this browser has switched off.</p>}
        {!parts && <p className="absolute inset-0 grid place-items-center text-[12px] text-[var(--sd-quiet)]">Loading the structures…</p>}
        <span className="pointer-events-none absolute top-3 left-4 text-[20px] font-semibold tracking-[-0.02em] text-[var(--sd-ink)]">{sa}</span>
        <span className="pointer-events-none absolute top-3 right-4 text-right text-[20px] font-semibold tracking-[-0.02em] text-[var(--sd-ink)]">
          {sb}
          {!hit.ion_b && <span className="block text-[11px] font-normal tracking-normal text-[var(--sd-quiet)]">what it falls out as</span>}
        </span>
        {!sync && <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause the animation" : "Play the animation"}
          className="absolute bottom-2 left-2 grid h-8 w-8 place-items-center rounded-full bg-[var(--sd-bg-soft)] text-[var(--sd-text)] shadow-[var(--sd-shadow-inset)] hover:bg-[var(--sd-pistachio)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sd-accent)]">
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>}
      </div>
      {!compact && <figcaption className="text-[12.5px] leading-relaxed text-[var(--sd-text)]">
        {hit.product_formed && (
          <span className="font-medium text-[var(--sd-ink)]">
            Forms {formed?.display_formula || formed?.formula || hit.product_formed}
            {formed?.display_formula ? ` (${hit.product_formed})` : ""}.{" "}
          </span>
        )}
        {hit.effect}
      </figcaption>}
    </figure>
  );
}
