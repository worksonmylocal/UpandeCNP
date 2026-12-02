/* The anatomy kit's React drawing parts (Solid, Line, Dots, FaceText), trimmed to what the rig figure uses. */
import * as React from "react";
import type { Flat, LineTone, SolidPaths, Tone } from "./iso-kit";

interface SolidProps {
  paths: SolidPaths;
  tone?: Tone;
  crease?: Tone | "none";
  lit?: boolean;
  flat?: boolean;
  className?: string;
  inner?: React.ReactNode;
  children?: React.ReactNode;
}

export function Solid({ paths, tone = "hi", crease = "faint", lit = false, flat = false, className, inner, children }: SolidProps) {
  return (
    <g className={className ? `iso-solid ${className}` : "iso-solid"} data-lit={lit ? "" : undefined}>
      <path className="iso-fill" d={paths.fill} />
      {flat ? null : paths.shades.map((d, shade) => (d ? <path key={shade} className="iso-shade" data-shade={shade} d={d} /> : null))}
      {flat ? null : <path className="iso-top" d={paths.top} />}
      {crease === "none" || !paths.crease ? null : <path className="iso-line iso-crease" data-tone={crease} d={paths.crease} />}
      {crease === "none" || !paths.bevel ? null : <path className="iso-line iso-bevel" data-tone={crease} d={paths.bevel} />}
      {inner}
      <path className="iso-line iso-edge" data-tone={tone} d={paths.outline} />
      {children}
    </g>
  );
}

export function Line({ d, tone = "lo", dotted = false, flow = false, className, free }: {
  d: string; tone?: LineTone; dotted?: boolean; flow?: boolean; className?: string; free?: boolean;
}) {
  if (!d) return null;
  return (
    <path className={className ? `iso-line ${className}` : "iso-line"} data-tone={tone} data-dotted={dotted ? "" : undefined}
      data-flow={flow ? "" : undefined} data-free={free ? "" : undefined} d={d} />
  );
}

const tenth = (value: number) => Math.round(value * 10) / 10;

export function Dots({ points, size = 0.5, tone = "mid" }: { points: Flat[]; size?: number; tone?: Tone }) {
  return (
    <g className="iso-dots" data-tone={tone}>
      {points.map(([x, y], index) => <circle key={index} cx={tenth(x)} cy={tenth(y)} r={size} />)}
    </g>
  );
}

export function FaceText({ transform, children, size = 3, tone = "mid", anchor = "start", className }: {
  transform: string; children: React.ReactNode; size?: number; tone?: Tone; anchor?: "start" | "middle" | "end"; className?: string;
}) {
  return (
    <text className={className ? `iso-face-text ${className}` : "iso-face-text"} data-tone={tone} transform={transform} fontSize={size} textAnchor={anchor}>
      {children}
    </text>
  );
}
