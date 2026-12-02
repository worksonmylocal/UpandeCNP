/* The anatomy kit's live helpers (reduced motion, in view, a frame loop), trimmed to what the rig figure uses. */
import * as React from "react";

const STILLNESS = "(prefers-reduced-motion: reduce)";
const LONGEST_FRAME = 1 / 30;

export const asksForStillness = () => typeof window !== "undefined" && window.matchMedia(STILLNESS).matches;

export function useStillness() {
  return React.useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(STILLNESS);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    asksForStillness,
    () => false,
  );
}

/** Whether the element is on screen (with a margin), so the loop stops when it is not. */
export function useInView<T extends Element>(ref: React.RefObject<T | null>) {
  const [inView, setInView] = React.useState(false);
  React.useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setInView(Boolean(entries.at(-1)?.isIntersecting)), { rootMargin: "120px 0px" });
    io.observe(node);
    return () => io.disconnect();
  }, [ref]);
  return inView;
}

/** A requestAnimationFrame loop with the frame's dt in seconds; it runs while `running` and `tick` returns true. */
export function useLoop(tick: (dt: number, t: number) => boolean, running: boolean) {
  const latest = React.useRef(tick);
  latest.current = tick;
  React.useEffect(() => {
    if (!running) return;
    let frame = 0;
    let last = 0;
    let clock = 0;
    const step = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, LONGEST_FRAME) : 1 / 60;
      last = now;
      clock += dt;
      frame = latest.current(dt, clock) ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [running]);
}

export function follow(current: number, target: number, dt: number, seconds: number) {
  const next = current + (target - current) * (1 - Math.exp(-dt / seconds));
  return Math.abs(target - next) < 1e-3 ? target : next;
}
