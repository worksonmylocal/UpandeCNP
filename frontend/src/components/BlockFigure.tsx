import type * as React from "react";
import { leafPaint } from "@/components/LeafArt";
import { cn } from "@/lib/utils";

/**
 * A block drawn as an isometric bed, with pointers naming what the page
 * reads off it: its area (the bed), its plants (a row of them), the crop's
 * stage (the tallest plant) and its feeding (the granules on the soil).
 *
 * The drawing is SVG on a 2:1 isometric grid; the labels are HTML laid over
 * it at the leader lines' ends, so they stay real text at any width (an SVG
 * label would shrink with the drawing on a phone; there they sit above and
 * below it instead). The four callouts sit at
 * the corners, in the order area, plants, stage, feeding.
 */

export interface Callout {
  label: string;
  value: React.ReactNode;
}

const W = 360;
const H = 150;
// The bed's top face: a 2:1 rhombus, and how thick the bed is.
const TOP = { x: 180, y: 26 };
const RIGHT = { x: 254, y: 63 };
const BOTTOM = { x: 180, y: 100 };
const LEFT = { x: 106, y: 63 };
const DEPTH = 14;

/** A point on the top face: u runs toward the right corner, v toward the left. */
function onBed(u: number, v: number) {
  return { x: TOP.x + u * (RIGHT.x - TOP.x) + v * (LEFT.x - TOP.x), y: TOP.y + u * (RIGHT.y - TOP.y) + v * (LEFT.y - TOP.y) };
}

/** A two-leaf seedling standing at (x, y), `h` tall. */
function Plant({ x, y, h, accent }: { x: number; y: number; h: number; accent?: string }) {
  const p = leafPaint(accent);
  const l = h * 0.75;
  return (
    <g>
      <ellipse cx={x} cy={y + 0.6} rx={3.2} ry={1.4} fill="var(--sd-line)" />
      <path d={`M${x} ${y} L${x} ${y - h}`} stroke={p.stroke} strokeWidth={1} strokeLinecap="round" />
      <path d={`M${x} ${y - h * 0.55} c ${-l * 0.35} ${-l * 0.5} ${-l * 0.9} ${-l * 0.55} ${-l} ${-l * 0.2} c ${l * 0.35} ${l * 0.35} ${l * 0.75} ${l * 0.35} ${l} ${l * 0.2} z`}
        fill={p.fill} stroke={p.stroke} strokeWidth={0.9} strokeLinejoin="round" />
      <path d={`M${x} ${y - h} c ${l * 0.35} ${-l * 0.5} ${l * 0.9} ${-l * 0.55} ${l} ${-l * 0.2} c ${-l * 0.35} ${l * 0.35} ${-l * 0.75} ${l * 0.35} ${-l} ${l * 0.2} z`}
        fill={p.fill} stroke={p.stroke} strokeWidth={0.9} strokeLinejoin="round" />
    </g>
  );
}

// Where each pointer starts on the drawing and where its label sits (fraction of the height).
const ANCHORS = [
  { at: { x: (TOP.x + LEFT.x) / 2, y: (TOP.y + LEFT.y) / 2 }, side: "left", y: 0.2 },
  { at: onBed(0.72, 0.2), side: "right", y: 0.2 },
  { at: onBed(0.28, 0.62), side: "left", y: 0.8 },
  { at: onBed(0.62, 0.78), side: "right", y: 0.8 },
] as const;
const EDGE_L = 96;
const EDGE_R = W - 96;

export function BlockFigure({
  callouts, accent, className, title,
}: {
  /** Area, plants, stage, feeding: up to four, placed clockwise from the top left. */
  callouts: Callout[];
  accent?: string;
  className?: string;
  /** The figure's accessible name (the callouts are read as text after it). */
  title: string;
}) {
  const p = leafPaint(accent);
  // Plant rows along the bed; the tallest marks the stage pointer's plant.
  const plants: { x: number; y: number; h: number }[] = [];
  for (let r = 1; r <= 4; r++) {
    for (let c = 1; c <= 5; c++) {
      const u = c / 6;
      const v = r / 5;
      const pt = onBed(u, v);
      plants.push({ ...pt, h: 7 + ((r * 3 + c * 5) % 4) });
    }
  }
  plants.sort((a, b) => a.y - b.y);
  const stage = ANCHORS[2].at;
  const feed = ANCHORS[3].at;
  return (
    <figure role="group" className={cn("mx-auto grid w-full min-w-0 max-w-[560px] grid-cols-2 gap-x-3 gap-y-1 sm:relative sm:block", className)} aria-label={title}>
      <svg viewBox={`0 0 ${W} ${H}`} className="order-3 col-span-2 block h-auto w-full" aria-hidden focusable="false">
        {/* the bed: left and right faces, then the soil on top */}
        <path d={`M${LEFT.x} ${LEFT.y} L${BOTTOM.x} ${BOTTOM.y} L${BOTTOM.x} ${BOTTOM.y + DEPTH} L${LEFT.x} ${LEFT.y + DEPTH} Z`}
          fill="var(--sd-pistachio)" stroke="var(--sd-quiet)" strokeWidth={0.8} strokeLinejoin="round" />
        <path d={`M${BOTTOM.x} ${BOTTOM.y} L${RIGHT.x} ${RIGHT.y} L${RIGHT.x} ${RIGHT.y + DEPTH} L${BOTTOM.x} ${BOTTOM.y + DEPTH} Z`}
          fill="var(--sd-pistachio-2)" stroke="var(--sd-quiet)" strokeWidth={0.8} strokeLinejoin="round" />
        <path d={`M${TOP.x} ${TOP.y} L${RIGHT.x} ${RIGHT.y} L${BOTTOM.x} ${BOTTOM.y} L${LEFT.x} ${LEFT.y} Z`}
          fill="var(--sd-bg-soft)" stroke="var(--sd-quiet)" strokeWidth={0.8} strokeLinejoin="round" />
        {/* furrows between the rows */}
        {[0.3, 0.5, 0.7].map((v) => {
          const a = onBed(0.04, v);
          const b = onBed(0.96, v);
          return <path key={v} d={`M${a.x} ${a.y} L${b.x} ${b.y}`} stroke="var(--sd-line)" strokeWidth={1} strokeDasharray="2 3" />;
        })}
        {/* feeding: granules on the soil */}
        {[[0, 0], [4, 1.5], [-3, 2.5], [6, -1.5], [1, 3.6], [-5, -0.8]].map(([dx, dy], i) => (
          <circle key={i} cx={feed.x + dx} cy={feed.y + dy} r={1.3} fill="var(--sd-text)" opacity={0.65} />
        ))}
        {plants.map((pl, i) => (
          <Plant key={i} x={pl.x} y={pl.y} h={Math.abs(pl.x - stage.x) < 4 && Math.abs(pl.y - stage.y) < 4 ? 15 : pl.h} accent={accent} />
        ))}
        {/* the pointers */}
        {ANCHORS.slice(0, callouts.length).map((a, i) => {
          const ex = a.side === "left" ? EDGE_L : EDGE_R;
          const ey = a.y * H;
          const elbow = a.side === "left" ? ex + 10 : ex - 10;
          return (
            <g key={i}>
              <path d={`M${a.at.x} ${a.at.y} L${elbow} ${ey} L${ex} ${ey}`} fill="none" stroke="var(--sd-text)" strokeWidth={0.9} />
              <circle cx={a.at.x} cy={a.at.y} r={2.6} fill="var(--sd-card)" stroke={p.stroke} strokeWidth={1.2} />
            </g>
          );
        })}
      </svg>
      {callouts.slice(0, 4).map((c, i) => {
        const a = ANCHORS[i];
        // On a phone the labels sit above and below the drawing, two by two; from sm up they sit at the pointers' ends.
        const style = { "--at": `${a.y * 100}%`, "--w": `${(EDGE_L / W) * 100 - 1}%` } as React.CSSProperties;
        return (
          <div key={c.label}
            className={cn("min-w-0 leading-tight sm:absolute sm:top-[var(--at)] sm:w-[var(--w)] sm:-translate-y-1/2",
              ["order-1", "order-2", "order-4", "order-5"][i],
              a.side === "left" ? "text-left sm:left-0 sm:pr-1 sm:text-right" : "text-right sm:right-0 sm:pl-1 sm:text-left")}
            style={style}>
            <span className="block text-[11px] text-[var(--sd-quiet)]">{c.label}</span>
            <span className="line-clamp-3 break-words text-[12.5px] font-semibold tabular-nums text-[var(--sd-ink)] sm:text-[13.5px]">{c.value}</span>
          </div>
        );
      })}
    </figure>
  );
}
