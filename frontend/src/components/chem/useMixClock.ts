/**
 * The one clock the mix simulation runs on, in simulated minutes. The rig figure and the 3D clash view subscribe to
 * it and draw every frame; React state (`t`) follows at a coarser pace for the scrubber, the readout and the lamps.
 * At 1x one simulated minute passes in one second. Under reduced motion "play" steps from event to event, with no
 * motion in between.
 */
import * as React from "react";
import type { Timeline } from "@/lib/mixsim";
import { useStillness } from "./rig/kit/live";

export const SPEEDS = [0.5, 1, 2, 4] as const;
const COARSE_MS = 90;
const STEP_MS = 1400;

export interface MixClock {
  t: number;
  tRef: React.MutableRefObject<number>;
  playing: boolean;
  speed: number;
  still: boolean;
  duration: number;
  play: () => void;
  pause: () => void;
  restart: () => void;
  seek: (t: number) => void;
  step: (dir: 1 | -1) => void;
  setSpeed: (s: number) => void;
  subscribe: (fn: (t: number) => void) => () => void;
}

export function useMixClock(tl: Timeline): MixClock {
  const still = useStillness();
  const tRef = React.useRef(tl.duration);
  const [t, setT] = React.useState(tl.duration);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState(2);
  const subs = React.useRef(new Set<(t: number) => void>());
  const lastCoarse = React.useRef(0);

  const emit = React.useCallback((v: number, coarse: boolean) => {
    tRef.current = v;
    subs.current.forEach((fn) => fn(v));
    const now = performance.now();
    if (coarse || now - lastCoarse.current > COARSE_MS) {
      lastCoarse.current = now;
      setT(v);
    }
  }, []);

  // a new mix: stop, and show where it ends up
  React.useEffect(() => {
    setPlaying(false);
    emit(tl.duration, true);
  }, [tl, emit]);

  React.useEffect(() => {
    if (!playing) return;
    if (still) {
      const id = window.setInterval(() => {
        const next = tl.events.find((e) => e.t > tRef.current + 1e-6);
        if (!next) { setPlaying(false); return; }
        emit(next.t, true);
        if (next.t >= tl.duration) setPlaying(false);
      }, STEP_MS);
      return () => window.clearInterval(id);
    }
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 1 / 20) : 0;
      last = now;
      const next = Math.min(tl.duration, tRef.current + dt * speed);
      const end = next >= tl.duration;
      emit(next, end);
      if (end) { setPlaying(false); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, still, speed, tl, emit]);

  const seek = React.useCallback((v: number) => emit(Math.min(tl.duration, Math.max(0, v)), true), [tl, emit]);
  const play = React.useCallback(() => {
    if (tl.empty) return;
    if (tRef.current >= tl.duration - 1e-6) emit(0, true);
    setPlaying(true);
  }, [tl, emit]);
  const restart = React.useCallback(() => { emit(0, true); setPlaying(!tl.empty); }, [tl, emit]);
  const step = React.useCallback((dir: 1 | -1) => {
    setPlaying(false);
    const cur = tRef.current;
    const e = dir > 0 ? tl.events.find((x) => x.t > cur + 1e-6) : [...tl.events].reverse().find((x) => x.t < cur - 1e-6);
    emit(e ? e.t : dir > 0 ? tl.duration : 0, true);
  }, [tl, emit]);
  const subscribe = React.useCallback((fn: (t: number) => void) => {
    subs.current.add(fn);
    fn(tRef.current);
    return () => { subs.current.delete(fn); };
  }, []);

  return {
    t, tRef, playing, speed, still, duration: tl.duration, play, pause: () => setPlaying(false), restart, seek, step, setSpeed, subscribe,
  };
}
