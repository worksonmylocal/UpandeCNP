import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Hand-drawn leaves: the one illustration language of the app.
 *
 * Every shape is an almond leaf (two cubic curves) with a midrib, drawn in
 * the page's own inks: the outline is the accent mixed into the ink, the fill
 * the accent mixed into the card, so the leaves follow the surface they sit on
 * (light or dark) and the crop's accent where one is passed. Decorative only:
 * every use is aria-hidden and the words next to it carry the meaning.
 */

const DEFAULT_ACCENT = "var(--sd-sev-moderate)";

/** The fill and outline of a leaf drawn with this accent. */
export function leafPaint(accent: string = DEFAULT_ACCENT) {
  return {
    fill: `color-mix(in oklab, ${accent} 20%, var(--sd-card))`,
    stroke: `color-mix(in oklab, ${accent} 72%, var(--sd-ink))`,
    vein: `color-mix(in oklab, ${accent} 45%, var(--sd-card))`,
  };
}

/** An almond leaf `len` long and `w` wide, its stalk at (0, 0), pointing along +x. */
function leafPath(len: number, w: number) {
  return `M0 0 C ${len * 0.28} ${-w} ${len * 0.72} ${-w * 0.95} ${len} 0 C ${len * 0.7} ${w * 0.85} ${len * 0.3} ${w * 0.9} 0 0 Z`;
}

/** One leaf: stalk at (x, y), turned `angle` degrees, with a midrib and a few veins. */
export function Leaf({
  x, y, angle, len, w, accent, veins = 2,
}: { x: number; y: number; angle: number; len: number; w: number; accent?: string; veins?: number }) {
  const p = leafPaint(accent);
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path d={leafPath(len, w)} fill={p.fill} stroke={p.stroke} strokeWidth={1.1} strokeLinejoin="round" />
      <path d={`M0 0 Q ${len * 0.5} ${-w * 0.08} ${len * 0.94} 0`} fill="none" stroke={p.stroke} strokeWidth={0.8} strokeLinecap="round" />
      {Array.from({ length: veins }, (_, i) => {
        const t = (i + 1) / (veins + 1);
        const vx = len * (0.15 + t * 0.6);
        return (
          <g key={i} stroke={p.stroke} strokeWidth={0.6} strokeLinecap="round" opacity={0.7}>
            <path d={`M${vx} 0 Q ${vx + len * 0.08} ${-w * 0.35} ${vx + len * 0.14} ${-w * 0.6}`} fill="none" />
            <path d={`M${vx} 0 Q ${vx + len * 0.08} ${w * 0.32} ${vx + len * 0.14} ${w * 0.55}`} fill="none" />
          </g>
        );
      })}
    </g>
  );
}

/**
 * A short stem ending in a leaf: the page header's eyebrow mark, in place of
 * the plain rule. It sits at text height and takes the text colour.
 */
export function LeafSprig({ className, accent }: { className?: string; accent?: string }) {
  const p = leafPaint(accent);
  return (
    <svg viewBox="0 0 30 12" width={30} height={12} className={cn("shrink-0 overflow-visible", className)} aria-hidden focusable="false">
      <path d="M0 7.5 C 6 7.5 11 7.2 16 6.2" fill="none" stroke="var(--sd-text)" strokeWidth={1} strokeLinecap="round" />
      <g transform="translate(16 6.2) rotate(-16)">
        <path d={leafPath(13, 4.4)} fill={p.fill} stroke={p.stroke} strokeWidth={1} strokeLinejoin="round" />
        <path d="M0 0 Q 6.5 -0.3 12 0" fill="none" stroke={p.stroke} strokeWidth={0.6} strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * A spray of leaves on an arching stem, for empty states and the first load.
 * `size` is its width in px; the height follows.
 */
export function LeafSpray({ size = 120, accent, className }: { size?: number; accent?: string; className?: string }) {
  const p = leafPaint(accent);
  return (
    <svg viewBox="0 0 120 96" width={size} height={(size * 96) / 120} className={cn("shrink-0", className)} aria-hidden focusable="false">
      {/* soil line */}
      <path d="M18 88 C 40 85 80 85 102 88" fill="none" stroke="var(--sd-line)" strokeWidth={2} strokeLinecap="round" />
      {/* the stem, arching up and over */}
      <path d="M58 88 C 56 70 54 52 60 38 C 66 24 78 16 92 12" fill="none" stroke={p.stroke} strokeWidth={1.4} strokeLinecap="round" />
      <Leaf x={57} y={74} angle={200} len={30} w={9} accent={accent} />
      <Leaf x={56} y={60} angle={-28} len={32} w={10} accent={accent} veins={3} />
      <Leaf x={58} y={46} angle={208} len={26} w={8} accent={accent} />
      <Leaf x={66} y={30} angle={-58} len={22} w={7} accent={accent} />
      <Leaf x={80} y={18} angle={-8} len={18} w={6} accent={accent} veins={1} />
    </svg>
  );
}

/**
 * An empty state with a leaf spray: what is missing, and the next step.
 * The message is the content; the leaves only set it apart from a table row.
 */
export function LeafEmpty({
  title, children, action, accent, className,
}: { title: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode; accent?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-4 py-8 text-center", className)}>
      <LeafSpray size={104} accent={accent} />
      <div className="max-w-[44ch]">
        <p className="text-[14px] font-medium text-[var(--sd-ink)]">{title}</p>
        {children && <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--sd-muted)]">{children}</p>}
      </div>
      {action}
    </div>
  );
}
