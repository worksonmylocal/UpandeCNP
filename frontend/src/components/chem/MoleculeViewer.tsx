import { useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw, RotateCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  cssVar, ELEMENT_NAMES, elementColor, hasWebGL, load3Dmol, placeModel, prefersReducedMotion,
  type DrawStyle, type GLViewer,
} from "@/lib/mol";

export interface Placed {
  sdf: string;
  at: [number, number, number];
}

/**
 * One interactive 3D scene of one or more structures: drag to rotate, scroll or pinch to zoom, and buttons for
 * the same from the keyboard. Atom colours are Jmol's, with a legend of the elements present.
 */
export function MoleculeViewer({
  models, style, label, spin = true, className, onLegend,
}: {
  models: Placed[];
  style: DrawStyle;
  /** what the scene shows, for screen readers */
  label: string;
  spin?: boolean;
  className?: string;
  onLegend?: (rows: { elem: string; name: string; color: string; count: number }[]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<GLViewer | null>(null);
  /** how far to zoom in once the structure fills the view */
  const fit = useRef(1.6);
  const [failed, setFailed] = useState<string | null>(null);
  const [legend, setLegend] = useState<{ elem: string; name: string; color: string; count: number }[]>([]);
  const key = models.map((m) => `${m.at.join(",")}:${m.sdf.length}:${m.sdf.slice(0, 40)}`).join("|");

  useEffect(() => {
    let gone = false;
    if (!hasWebGL()) {
      setFailed("This browser cannot draw 3D (WebGL is off), so the structure is listed below instead.");
      return;
    }
    void load3Dmol().then((mol) => {
      if (gone || !host.current) return;
      try {
        if (!viewer.current) {
          viewer.current = mol.createViewer(host.current, { backgroundColor: cssVar("--sd-card", "#ffffff"), antialias: true } as never);
        }
        const v = viewer.current;
        v.removeAllModels();
        v.removeAllShapes();
        const counts = new Map<string, number>();
        for (const m of models) {
          const model = placeModel(v, m.sdf, m.at, style);
          for (const a of model.selectedAtoms({})) counts.set(String(a.elem), (counts.get(String(a.elem)) ?? 0) + 1);
        }
        // zoomTo fits the atoms; on a narrow (phone) view a little less, so a wide ring of ions is not cut off
        const box = host.current.getBoundingClientRect();
        const narrow = Math.min(1, box.width / Math.max(1, box.height));
        fit.current = (models.length > 1 ? 0.8 : 1.6) * narrow;
        v.resize();
        v.zoomTo();
        v.zoom(fit.current);
        v.render();
        const rows = [...counts.entries()].map(([elem, count]) => ({ elem, count, name: ELEMENT_NAMES[elem] ?? elem, color: elementColor(mol, elem) }));
        setLegend(rows);
        onLegend?.(rows);
        setFailed(null);
      } catch {
        setFailed("The structure could not be drawn in 3D; it is listed below instead.");
      }
    });
    return () => { gone = true; };
  }, [key, style]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    v.spin(spin && !prefersReducedMotion() ? "y" : false, 0.4, true);
  }, [spin, key, style, legend]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let w = 0;
    const ro = new ResizeObserver(([e]) => {
      const v = viewer.current;
      if (!v) return;
      v.resize();
      // a new width (a phone turned, the sidebar folded) frames the structure again
      if (w && Math.abs(e.contentRect.width - w) > 40) { v.zoomTo(); v.zoom(fit.current); }
      w = e.contentRect.width;
      v.render();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      viewer.current?.spin(false);
      viewer.current?.clear();
      viewer.current = null;
      el.innerHTML = "";
    };
  }, []);

  const act = (f: (v: GLViewer) => void) => { const v = viewer.current; if (v) { f(v); v.render(); } };

  return (
    <div className={cn("relative flex min-w-0 flex-col", className)}>
      <div className="relative min-h-[260px] flex-1 overflow-hidden rounded-[var(--sd-radius-lg)] bg-[var(--sd-card)] shadow-[var(--sd-shadow-inset)]">
        <div ref={host} role="img" aria-label={label} className="absolute inset-0 touch-none" />
        {failed && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-[var(--sd-muted)]">{failed}</p>}
        <div className="absolute right-2 bottom-2 flex gap-1" role="group" aria-label="View controls">
          {[
            { l: "Turn left", i: RotateCcw, f: (v: GLViewer) => v.rotate(-30, "y") },
            { l: "Turn right", i: RotateCw, f: (v: GLViewer) => v.rotate(30, "y") },
            { l: "Zoom out", i: Minus, f: (v: GLViewer) => v.zoom(0.8) },
            { l: "Zoom in", i: Plus, f: (v: GLViewer) => v.zoom(1.25) },
          ].map(({ l, i: Icon, f }) => (
            <button key={l} type="button" aria-label={l} title={l} onClick={() => act(f)}
              className="grid h-8 w-8 place-items-center rounded-full bg-[var(--sd-bg-soft)] text-[var(--sd-text)] shadow-[var(--sd-shadow-inset)] hover:bg-[var(--sd-pistachio)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sd-accent)]">
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      </div>
      {legend.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-1.5 text-[12px] text-[var(--sd-text)]" aria-label="Atom colours">
          {legend.map((r) => (
            <li key={r.elem} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="inline-block h-3 w-3 rounded-full ring-1 ring-[var(--sd-line)]" style={{ background: r.color }} />
              <span className="font-medium">{r.elem}</span>
              <span className="text-[var(--sd-quiet)]">{r.name} · {r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
