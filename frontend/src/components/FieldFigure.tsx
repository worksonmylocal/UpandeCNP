import type * as React from "react";
import { Leaf, leafPaint } from "@/components/LeafArt";
import { cn } from "@/lib/utils";

/**
 * The season drawn as a field: twelve isometric beds of trees, the block
 * figure (BlockFigure) grown into a farm. Each bed stands for a twelfth of
 * the season's block plans: its trees in full leaf where the plans are
 * applied, pale where they are still to come, a red flag where they are past
 * their month. A store shed at the corner stands for what the feeding costs.
 *
 * Six pointers name the live figures; their labels are HTML laid over the
 * drawing at the leader lines' ends (real text at any width). On a phone the
 * labels leave the drawing and sit above and below it, three and three.
 *
 * One entrance: the beds rise back to front, then the pointers draw. Off when
 * the reader asks for reduced motion (index.css, .cnp-rise / .cnp-draw).
 */

export interface FieldCallout {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "good" | "bad";
}

const W = 760;
const H = 290;
const O = { x: 323, y: 44 }; // the field's back corner
const BED_U = 56;
const BED_V = 40;
const GAP_U = 10;
const GAP_V = 10;
const COLS = 4;
const ROWS = 3;
const DEPTH = 7;
const U = COLS * BED_U + (COLS - 1) * GAP_U;
const V = ROWS * BED_V + (ROWS - 1) * GAP_V;
const EDGE_L = 165;
const EDGE_R = W - 165;

/** Field coordinates (u to the right-back, v to the left-front) on the 2:1 isometric drawing. */
const iso = (u: number, v: number) => ({ x: O.x + u - v, y: O.y + (u + v) / 2 });

interface Bed { c: number; r: number; u: number; v: number; state: "applied" | "pending" | "overdue" }

function poly(pts: { x: number; y: number }[]) {
  return pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") + " Z";
}

/** An orchard tree: a short trunk under a rounded canopy. */
function Tree({ x, y, s, full }: { x: number; y: number; s: number; full: boolean }) {
  const p = leafPaint();
  const fill = full ? "color-mix(in oklab, var(--sd-sev-moderate) 52%, var(--sd-card))" : p.fill;
  return (
    <g>
      <ellipse cx={x} cy={y + 0.8} rx={5.5 * s} ry={2.2 * s} fill="var(--sd-line)" />
      <path d={`M${x} ${y} L${x} ${y - 5 * s}`} stroke={p.stroke} strokeWidth={1.2} strokeLinecap="round" />
      <ellipse cx={x} cy={y - 10 * s} rx={6.6 * s} ry={5.8 * s} fill={fill} stroke={p.stroke} strokeWidth={0.9} />
      <path d={`M${x - 3 * s} ${y - 12 * s} q ${2 * s} ${-2.4 * s} ${4.5 * s} ${-1.2 * s}`} fill="none" stroke={p.stroke} strokeWidth={0.6} strokeLinecap="round" opacity={0.6} />
    </g>
  );
}

function BedShape({ b, i }: { b: Bed; i: number }) {
  const a = iso(b.u, b.v);
  const r = iso(b.u + BED_U, b.v);
  const z = iso(b.u + BED_U, b.v + BED_V);
  const l = iso(b.u, b.v + BED_V);
  const down = (p: { x: number; y: number }) => ({ x: p.x, y: p.y + DEPTH });
  const soil = b.state === "applied" ? "color-mix(in oklab, var(--sd-sev-moderate) 14%, var(--sd-bg-soft))" : "var(--sd-bg-soft)";
  const trees: { x: number; y: number }[] = [];
  for (const tv of [0.3, 0.72]) for (const tu of [0.2, 0.5, 0.8]) trees.push(iso(b.u + tu * BED_U, b.v + tv * BED_V));
  trees.sort((p, q) => p.y - q.y);
  return (
    <g className="cnp-rise" style={{ animationDelay: `${120 + i * 45}ms` }}>
      <path d={poly([l, z, down(z), down(l)])} fill="var(--sd-pistachio)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={poly([z, r, down(r), down(z)])} fill="var(--sd-pistachio-2)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={poly([a, r, z, l])} fill={soil} stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      {trees.map((t, k) => <Tree key={k} x={t.x} y={t.y} s={1} full={b.state === "applied"} />)}
      {b.state === "overdue" && (() => {
        const f = iso(b.u + BED_U * 0.92, b.v + BED_V * 0.95);
        return (
          <g>
            <path d={`M${f.x} ${f.y} L${f.x} ${f.y - 26}`} stroke="var(--sd-ink)" strokeWidth={1.1} strokeLinecap="round" />
            <path d={`M${f.x} ${f.y - 26} L${f.x + 12} ${f.y - 22} L${f.x} ${f.y - 18} Z`} fill="var(--sd-data-red)" />
          </g>
        );
      })()}
    </g>
  );
}

/** The store shed at the field's front corner: a box with a pitched roof. */
function Shed({ i }: { i: number }) {
  const u0 = U + 16, v0 = V - 52, du = 30, dv = 36, hgt = 18;
  const up = (p: { x: number; y: number }, h: number) => ({ x: p.x, y: p.y - h });
  const a = iso(u0, v0), r = iso(u0 + du, v0), z = iso(u0 + du, v0 + dv), l = iso(u0, v0 + dv);
  const ridgeB = up(iso(u0 + du / 2, v0), hgt + 10), ridgeF = up(iso(u0 + du / 2, v0 + dv), hgt + 10);
  return (
    <g className="cnp-rise" style={{ animationDelay: `${120 + i * 45}ms` }}>
      <path d={poly([l, z, up(z, hgt), up(l, hgt)])} fill="var(--sd-pistachio)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={poly([z, r, up(r, hgt), up(z, hgt)])} fill="var(--sd-pistachio-2)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      {/* the gable at the front, then the roof's two slopes */}
      <path d={poly([up(l, hgt), up(z, hgt), ridgeF])} fill="var(--sd-pistachio)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={poly([up(a, hgt), up(l, hgt), ridgeF, ridgeB])} fill="var(--sd-bg-soft)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      <path d={poly([up(r, hgt), up(z, hgt), ridgeF, ridgeB])} fill="var(--sd-card)" stroke="var(--sd-quiet)" strokeWidth={0.7} strokeLinejoin="round" />
      {/* the door, and two sacks at it */}
      {(() => {
        const d0 = iso(u0 + du * 0.35, v0 + dv), d1 = iso(u0 + du * 0.65, v0 + dv);
        return <path d={poly([d0, d1, up(d1, 11), up(d0, 11)])} fill="var(--sd-quiet)" opacity={0.55} />;
      })()}
    </g>
  );
}

const TONE = { default: "text-[var(--sd-ink)]", good: "text-[var(--sd-sev-moderate)]", bad: "text-[var(--sd-data-red)]" } as const;

/**
 * `applied` and `overdue` are shares of the season's plans (0 to 1); they set how many of the
 * twelve beds are in full leaf and how many carry a flag. Callouts, in order: three on the
 * left (top to bottom: applied, fertiliser, blocks), three on the right (trees, overdue, cost).
 */
export function FieldFigure({
  applied, overdue, callouts, title, className,
}: { applied: number; overdue: number; callouts: FieldCallout[]; title: string; className?: string }) {
  const n = COLS * ROWS;
  const nApplied = Math.max(0, Math.min(n, Math.round(applied * n)));
  const nOverdue = overdue > 0 ? Math.max(1, Math.min(n - nApplied, Math.round(overdue * n))) : 0;
  // Applied beds fill column by column from the back left; overdue beds are the last ones, at the front right.
  const beds: Bed[] = [];
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
    const k = c * ROWS + r;
    beds.push({ c, r, u: c * (BED_U + GAP_U), v: r * (BED_V + GAP_V), state: k < nApplied ? "applied" : k >= n - nOverdue ? "overdue" : "pending" });
  }
  const order = [...beds].sort((a, b) => a.c + a.r - (b.c + b.r) || a.c - b.c);
  const center = (c: number, r: number) => iso(c * (BED_U + GAP_U) + BED_U / 2, r * (BED_V + GAP_V) + BED_V / 2);
  const flagBed = beds.find((b) => b.state === "overdue");

  // Where each pointer starts on the drawing, its side, and where its label sits (fraction of the height).
  const anchors: { at: { x: number; y: number }; side: "left" | "right"; y: number }[] = [
    { at: (() => { const p = center(0, 1); return { x: p.x, y: p.y - 14 }; })(), side: "left", y: 0.16 },
    { at: center(1, 2), side: "left", y: 0.5 },
    { at: (() => { const p = iso(U * 0.62, V); return { x: p.x, y: p.y + DEPTH / 2 }; })(), side: "left", y: 0.86 },
    { at: (() => { const p = center(2, 0); return { x: p.x, y: p.y - 14 }; })(), side: "right", y: 0.16 },
    { at: flagBed ? (() => { const f = iso(flagBed.u + BED_U * 0.92, flagBed.v + BED_V * 0.95); return { x: f.x + 6, y: f.y - 22 }; })() : center(3, 1), side: "right", y: 0.46 },
    { at: (() => { const p = iso(U + 31, V - 34); return { x: p.x + 8, y: p.y - 14 }; })(), side: "right", y: 0.84 },
  ];
  const granules = center(1, 2);

  return (
    <figure role="group" aria-label={title}
      className={cn("relative mx-auto grid w-full min-w-0 max-w-[940px] grid-cols-3 gap-x-3 gap-y-3 md:block", className)}>
      {/* On a phone the labels leave the drawing, so it is cropped to the field and drawn larger. */}
      <div className="order-4 col-span-3 overflow-hidden">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto max-md:-ml-[29%] max-md:w-[158%] md:w-full" aria-hidden focusable="false">
        {/* the ground the field sits on */}
        <ellipse cx={O.x + (U - V) / 2 + 20} cy={O.y + (U + V) / 4 + 16} rx={(U + V) / 2 + 36} ry={(U + V) / 4 + 22} fill="color-mix(in oklab, var(--sd-sev-moderate) 6%, transparent)" />
        {order.map((b, i) => <BedShape key={`${b.c}-${b.r}`} b={b} i={i} />)}
        <Shed i={order.length} />
        {/* granules spread on the bed the fertiliser pointer names */}
        <g className="cnp-rise" style={{ animationDelay: "720ms" }}>
          {[[0, 6], [5, 8], [-4, 9], [8, 5], [2, 11], [-7, 6], [10, 9]].map(([dx, dy], i) => (
            <circle key={i} cx={granules.x + dx} cy={granules.y + dy} r={1.4} fill="var(--sd-text)" opacity={0.7} />
          ))}
        </g>
        {anchors.slice(0, callouts.length).map((a, i) => {
          const ex = a.side === "left" ? EDGE_L : EDGE_R;
          const ey = a.y * H;
          const elbow = a.side === "left" ? ex + 12 : ex - 12;
          return (
            <g key={i} className="max-md:hidden">
              <path className="cnp-draw" style={{ animationDelay: `${780 + i * 60}ms` }} pathLength={1}
                d={`M${a.at.x.toFixed(1)} ${a.at.y.toFixed(1)} L${elbow} ${ey} L${ex} ${ey}`} fill="none" stroke="var(--sd-text)" strokeWidth={0.9} />
              <circle cx={a.at.x} cy={a.at.y} r={2.8} fill="var(--sd-card)" stroke="var(--sd-ink)" strokeWidth={1.2} />
            </g>
          );
        })}
      </svg>
      </div>
      {callouts.slice(0, 6).map((c, i) => {
        const a = anchors[i];
        const style = { "--at": `${a.y * 100}%`, "--w": `${(EDGE_L / W) * 100 - 1}%`, animationDelay: `${840 + i * 60}ms` } as React.CSSProperties;
        return (
          <div key={c.label} style={style}
            className={cn("cnp-fade min-w-0 leading-tight md:absolute md:top-[var(--at)] md:w-[var(--w)] md:-translate-y-1/2",
              ["order-1", "order-2", "order-3", "order-5", "order-6", "order-7"][i],
              a.side === "left" ? "md:left-0 md:pr-2 md:text-right" : "md:right-0 md:pl-2 md:text-left")}>
            <span className="block text-[11.5px] text-[var(--sd-muted)]">{c.label}</span>
            <span className={cn("block text-[17px] font-semibold tabular-nums tracking-[-0.01em] md:text-[22px]", TONE[c.tone ?? "default"])}>{c.value}</span>
            {c.hint && <span className="block text-[11px] text-[var(--sd-quiet)] md:text-[11.5px]">{c.hint}</span>}
          </div>
        );
      })}
    </figure>
  );
}

/** Soft leaves for the hero's background: a few large leaves drifting off the top-right corner. */
export function HeroLeaves({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 220" className={cn("pointer-events-none select-none", className)} aria-hidden focusable="false">
      <path d="M330 -10 C 280 30 250 70 236 120 C 226 158 214 190 196 230" fill="none" stroke={leafPaint().stroke} strokeWidth={1.2} strokeLinecap="round" opacity={0.6} />
      <Leaf x={300} y={14} angle={160} len={92} w={28} veins={4} />
      <Leaf x={262} y={62} angle={-30} len={78} w={24} veins={3} />
      <Leaf x={246} y={98} angle={200} len={84} w={26} veins={4} />
      <Leaf x={232} y={140} angle={-48} len={60} w={19} veins={3} />
      <Leaf x={214} y={186} angle={188} len={56} w={18} veins={2} />
    </svg>
  );
}
