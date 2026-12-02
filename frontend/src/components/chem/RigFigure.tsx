import { useMemo, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Pause, Play, RotateCcw, SkipBack, SkipForward, XCircle } from "lucide-react";
import type { MixResult } from "@/lib/chem";
import { clock as mmss, verdictOf, type Timeline, type Verdict } from "@/lib/mixsim";
import { cn } from "@/lib/utils";
import { RigArt } from "./rig/RigArt";
import { readoutOf, viewOf } from "./rig/model";
import { SPEEDS, type MixClock } from "./useMixClock";
import "./rig/rig.css";

const n0 = (v: number) => Math.round(v).toLocaleString();
const n1 = (v: number | null) => (v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }));

const STAGE_NAME = { A: "Tank A", B: "Tank B", line: "Water line" } as const;
const VERDICT_ICON: Record<Verdict, typeof CheckCircle2> = { viable: CheckCircle2, risky: AlertTriangle, fail: XCircle, empty: CheckCircle2 };
const VERDICT_WORD: Record<Verdict, string> = { viable: "Clear", risky: "Risky", fail: "Not viable", empty: "Empty" };

/**
 * Fig 1: the fertigation rig, running the mix. "Run mix" plays the timeline in the drawing: each tank fills, the
 * products go in and dissolve, the stirrer runs; ions a rule says clash meet and fall out, and then both stocks are
 * injected into the line, where the EC cell reads the dripper EC and the filter catches whatever came out.
 */
export function RigFigure({ result, dilution, tl, clock, aside }: {
  result: MixResult | null; dilution: number; tl: Timeline; clock: MixClock;
  /** shown beside the outcome (the 3D clash view) */
  aside?: ReactNode;
}) {
  const v = viewOf(result, dilution);
  const outcome = useMemo(() => verdictOf(tl), [tl]);
  const done = !tl.empty && clock.t >= tl.duration - 1e-6;
  const pct = tl.duration ? (clock.t / tl.duration) * 100 : 0;
  return (
    <figure className="cnp-rig m-0 min-w-0">
      <RigArt result={result} dilution={dilution} tl={tl} clock={clock} />

      <div className="rig-transport" role="group" aria-label="Mix simulation">
        <button type="button" className="rig-run" onClick={clock.playing ? clock.pause : clock.play} disabled={tl.empty}>
          {clock.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {clock.playing ? "Pause" : done ? "Run mix again" : clock.t > 0 ? "Resume" : "Run mix"}
        </button>
        <span className="rig-steps">
          <button type="button" className="rig-icon" onClick={() => clock.step(-1)} disabled={tl.empty} aria-label="Back to the previous step"><SkipBack aria-hidden /></button>
          <button type="button" className="rig-icon" onClick={() => clock.step(1)} disabled={tl.empty} aria-label="On to the next step"><SkipForward aria-hidden /></button>
          <button type="button" className="rig-icon" onClick={clock.restart} disabled={tl.empty} aria-label="Restart from the empty tanks"><RotateCcw aria-hidden /></button>
        </span>
        <label className="rig-scrub">
          <span className="sr-only">Time into the mix, minutes</span>
          <span className="rig-track" aria-hidden>
            <span className="rig-track-fill" style={{ width: `${pct}%` }} />
            {tl.events.filter((e) => e.t > 0 && e.t < tl.duration).map((e, i) => (
              <span key={i} className="rig-track-mark" style={{ left: `${(e.t / tl.duration) * 100}%` }} />
            ))}
            {outcome.first ? <span className="rig-track-mark" data-bad style={{ left: `${(outcome.first.onset / tl.duration) * 100}%` }} /> : null}
          </span>
          <input type="range" min={0} max={tl.duration || 1} step="any" value={clock.t} disabled={tl.empty}
            aria-valuetext={`${mmss(clock.t)} of ${mmss(tl.duration)}`}
            onChange={(e) => { clock.pause(); clock.seek(Number(e.target.value)); }} />
        </label>
        <span className="rig-time" aria-hidden>{mmss(clock.t)}<span> / {mmss(tl.duration)}</span></span>
        <span className="rig-speed" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={clock.speed === s} onClick={() => clock.setSpeed(s)}
              className={cn(clock.speed === s && "is-on")}>{s}×</button>
          ))}
        </span>
      </div>

      <div className="rig-below" data-aside={aside ? "" : undefined}>
      <div className="min-w-0">
      {!tl.empty && (
        <div className="rig-outcome" aria-live="polite">
          {done ? (
            <ul aria-label="How the mix ends">
              {outcome.stages.map((st) => {
                const Icon = VERDICT_ICON[st.verdict];
                return (
                  <li key={st.key} data-verdict={st.verdict}>
                    <Icon aria-hidden />
                    <span><b>{STAGE_NAME[st.key]}</b> <span className="rig-word">{VERDICT_WORD[st.verdict]}</span> {st.text}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rig-now">{tl.events.filter((e) => e.t <= clock.t + 1e-6).at(-1)?.label ?? "Ready"}</p>
          )}
        </div>
      )}

      <figcaption className="rig-legend">
        <span className="rig-keys">
          <span className="rig-key"><span className="rig-dot" style={{ background: "var(--sd-series-1)" }} />Cations</span>
          <span className="rig-key"><span className="rig-dot" style={{ background: "var(--sd-series-3)" }} />Anions</span>
          <span className="rig-key"><span className="rig-swatch" style={{ background: "var(--rig-precipitate)", opacity: 0.7 }} />Precipitate</span>
          <span className="rig-key"><span className="rig-dot" style={{ background: "var(--rig-ok)" }} />Lamp: clear</span>
          <span className="rig-key"><span className="rig-dot" style={{ background: "var(--rig-warn)" }} />caution</span>
          <span className="rig-key"><span className="rig-dot" style={{ background: "var(--rig-clash)" }} />severe</span>
        </span>
        <details>
          <summary>How the timings are worked out</summary>
          <p className="mt-1">
            Illustrative rules of thumb, not a chemical model. Each tank fills in 2 min; each product is poured in 0.5 min plus
            0.02 min per kg and dissolves in 1 min plus 0.25 min per kg, slower the stronger the stock (× 1 + g/L ÷ 250). The ions a
            rule names meet once a quarter of the later product has dissolved; what follows depends only on the rule's severity:
            a severe rule forms its solid after 0.5 min, clouds the stock in 1.5 min, settles in 4 min and blocks the filter once
            injected; a caution after 3 min, more thinly, over 4 and 6 min; an info rule, or one whose pH was not given, is only
            noted. Injection starts when both tanks are made up and the EC cell reaches the dripper EC in 3 min. In the line the
            stocks meet diluted: a pair still clashes there only when its two concentrations multiplied (mmol/L × mmol/L) pass
            the rule's limit (50 for a severe rule and 150 for a caution unless the rule sets its own). At 1× a simulated
            minute takes a second.
          </p>
        </details>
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
                <th scope="row">Line</th>
                <td colSpan={3}>Injected at 1:{n0(v.dilution)}</td>
                <td>{n1(v.fieldEc)}</td>
                <td>{result?.field.rules.filter((h) => h.clashes).map((h) => h.rule).join("; ") || (v.live ? "None" : "—")}</td>
              </tr>
            </tbody>
          </table>
        </details>
      </figcaption>
      </div>
      {aside}
      </div>
    </figure>
  );
}
