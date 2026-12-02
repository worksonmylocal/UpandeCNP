import type { MixResult } from "@/lib/chem";
import { RigArt } from "./rig/RigArt";
import { readoutOf, viewOf } from "./rig/model";
import "./rig/rig.css";

const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number | null) => (v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }));

/**
 * Fig 1: the fertigation rig the mix lab's numbers run through. Two stock tanks, each dosed into the header by its
 * own proportional injector; the stock's level and strength, any precipitate, the injection ratio and the field's
 * estimated EC all come from the mix (`result`) and the ratio (`dilution`, the 1:N the injectors are set to).
 */
export function RigFigure({ result, dilution }: { result: MixResult | null; dilution: number }) {
  const v = viewOf(result, dilution);
  return (
    <figure className="cnp-rig m-0 min-w-0">
      <RigArt result={result} dilution={dilution} />
      <figcaption className="rig-legend">
        <span className="rig-keys">
          <span className="rig-key"><span className="rig-swatch" style={{ background: "var(--rig-liquid)", opacity: 0.45 }} />Stock, deeper as it is stronger</span>
          <span className="rig-key"><span className="rig-swatch" style={{ background: "var(--rig-precipitate)", opacity: 0.6 }} />Precipitate, where a severe clash shares a tank</span>
          <span className="rig-key"><span className="rig-swatch" style={{ background: "var(--rig-clash)" }} />Clash lamp</span>
        </span>
        <span>
          Calcium goes in tank A and the sulphates and phosphates in tank B, so they never meet as concentrates. Each injector
          draws its stock at the set ratio (the index on its sleeve) into the header, and they meet only diluted, in the water
          the EC cell reads on its way to the drippers. The EC shown is an estimate from the cations (mS/cm ≈ meq/L ÷ 10).
        </span>
        <details>
          <summary>Rig figures as a table</summary>
          <table className="rig-table mt-1">
            <caption className="sr-only">{readoutOf(v)}</caption>
            <thead>
              <tr><th scope="col">Tank</th><th scope="col">Volume (L)</th><th scope="col">Product (kg)</th><th scope="col">g/L</th><th scope="col">Stock EC (mS/cm)</th><th scope="col">Severe clashes</th></tr>
            </thead>
            <tbody>
              {(["A", "B"] as const).map((k) => {
                const t = v.tanks[k];
                return (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td>{v.live ? n0(t.volume) : "—"}</td>
                    <td>{v.live ? t.kg.toLocaleString(undefined, { maximumFractionDigits: 1 }) : "—"}</td>
                    <td>{v.live ? n0(t.gl) : "—"}</td>
                    <td>{n1(t.ec)}</td>
                    <td>{v.live ? (t.severe.length ? t.severe.join("; ") : "None") : "—"}</td>
                  </tr>
                );
              })}
              <tr>
                <th scope="row">Field</th>
                <td colSpan={3}>Injected at 1:{n0(v.dilution)}</td>
                <td>{n1(v.fieldEc)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </details>
      </figcaption>
    </figure>
  );
}
