/**
 * Hash routes, like production's: #/<view>?farm=<farm>[&p=<programme>][&open=<doctype>/<name>]. A hash router because Frappe serves the page.
 */
import { useEffect, useState } from "react";

export const VIEWS = [
  "overview", "programmes", "plans", "budgets", "applications", "store-requests", "corrections", "attendance", "labour",
  "leaf", "calendars", "profiles", "norms", "fertigation", "chemistry", "blocks", "products", "settings",
] as const;
export type View = (typeof VIEWS)[number];

export interface Route {
  view: View;
  farm: string | null;
  /** the programme open in the builder */
  p: string | null;
}

export function parseRoute(hash: string): Route {
  const [path, query = ""] = (hash || "").replace(/^#\/?/, "").split("?");
  const view = (VIEWS as readonly string[]).includes(path) ? (path as View) : "overview";
  const q = new URLSearchParams(query);
  return { view, farm: q.get("farm") || null, p: q.get("p") || null };
}

export function routeHash(view: View, farm?: string | null, p?: string | null): string {
  const q = new URLSearchParams();
  if (farm) q.set("farm", farm);
  if (p) q.set("p", p);
  const s = q.toString();
  return `#/${view}${s ? `?${s}` : ""}`;
}

export function useRoute(): [Route, (view: View, farm?: string | null, p?: string | null) => void] {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);
  const go = (view: View, farm?: string | null, p?: string | null) => {
    window.location.hash = routeHash(view, farm === undefined ? route.farm : farm, p ?? null);
  };
  return [route, go];
}
