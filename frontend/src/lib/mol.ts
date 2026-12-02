/**
 * 3Dmol.js, loaded on first use (its own chunk, so no other page pays for it), and the little the chemistry
 * views need around it: atom colours for a legend, and placing several structures in one scene.
 */
import type { GLViewer, GLModel } from "3dmol";

type Mol = typeof import("3dmol");
let loading: Promise<Mol> | null = null;
export function load3Dmol(): Promise<Mol> {
  loading ??= import("3dmol").then((m) => ((m as unknown as { default?: Mol }).default ?? m) as Mol);
  return loading;
}

export type { GLViewer, GLModel };
export type DrawStyle = "stick" | "sphere";

/** Element names for the legend (chemistry, the same for every farm). */
export const ELEMENT_NAMES: Record<string, string> = {
  H: "Hydrogen", B: "Boron", C: "Carbon", N: "Nitrogen", O: "Oxygen", F: "Fluorine", Na: "Sodium", Mg: "Magnesium",
  P: "Phosphorus", S: "Sulfur", Cl: "Chlorine", K: "Potassium", Ca: "Calcium", Mn: "Manganese", Fe: "Iron", Co: "Cobalt",
  Ni: "Nickel", Cu: "Copper", Zn: "Zinc", Mo: "Molybdenum", Si: "Silicon", Se: "Selenium",
};

/** The Jmol colour of an element, as CSS. */
export function elementColor(mol: Mol, elem: string): string {
  const table = (mol.elementColors as unknown as { Jmol: Record<string, number | string> }).Jmol;
  const c = table[elem] ?? table[elem.toUpperCase()] ?? 0xff1493;
  return typeof c === "number" ? `#${c.toString(16).padStart(6, "0")}` : String(c);
}

/** The atoms of an SDF (V2000), counted by element: the accessible description of a drawing. */
export function atomCounts(sdf: string | null | undefined): [string, number][] {
  if (!sdf) return [];
  const lines = sdf.split(/\r?\n/);
  const counts = lines[3] ?? "";
  const n = parseInt(counts.slice(0, 3), 10);
  const out = new Map<string, number>();
  for (let i = 0; i < (Number.isFinite(n) ? n : 0); i++) {
    const el = (lines[4 + i] ?? "").slice(31, 34).trim();
    if (el) out.set(el, (out.get(el) ?? 0) + 1);
  }
  return [...out.entries()];
}

/** Whether an SDF is flat (a 2D drawing: every z is 0). */
export function isFlat(sdf: string | null | undefined): boolean {
  if (!sdf) return true;
  const lines = sdf.split(/\r?\n/);
  const n = parseInt((lines[3] ?? "").slice(0, 3), 10) || 0;
  for (let i = 0; i < n; i++) if (Math.abs(parseFloat((lines[4 + i] ?? "").slice(20, 30))) > 1e-3) return false;
  return true;
}

export function styleSpec(style: DrawStyle, single = false) {
  if (style === "sphere") return { sphere: { colorscheme: "Jmol", scale: 1 } };
  return { stick: { colorscheme: "Jmol", radius: 0.15 }, sphere: { colorscheme: "Jmol", scale: single ? 0.45 : 0.3 } };
}

/** Add a structure to a viewer, shifted by `at` (Å) and centred on its own middle. */
export function placeModel(viewer: GLViewer, sdf: string, at: [number, number, number], style: DrawStyle): GLModel {
  const model = viewer.addModel(sdf, "sdf");
  const atoms = model.selectedAtoms({});
  const n = atoms.length || 1;
  const cx = atoms.reduce((s, a) => s + (a.x ?? 0), 0) / n;
  const cy = atoms.reduce((s, a) => s + (a.y ?? 0), 0) / n;
  const cz = atoms.reduce((s, a) => s + (a.z ?? 0), 0) / n;
  for (const a of atoms) {
    a.x = (a.x ?? 0) - cx + at[0];
    a.y = (a.y ?? 0) - cy + at[1];
    a.z = (a.z ?? 0) - cz + at[2];
  }
  model.setStyle({}, styleSpec(style, atoms.length === 1));
  return model;
}

/** A CSS custom property's value, for things drawn outside CSS (the WebGL background). */
export function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Whether this browser can draw WebGL at all (3Dmol needs it). */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
