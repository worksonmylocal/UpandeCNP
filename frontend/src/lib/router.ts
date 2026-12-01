/**
 * Hash routes, like production's: #/<view>?farm=<farm>[&open=<doctype>/<name>]. A hash router because Frappe serves the page.
 */
import { useEffect, useState } from "react";

export const VIEWS = [
  "overview", "programmes", "plans", "budgets", "applications", "store-requests", "corrections", "attendance",
  "leaf", "calendars", "profiles", "norms", "blocks", "products", "settings",
] as const;
export type View = (typeof VIEWS)[number];

export interface Route {
  view: View;
  farm: string | null;
}

export function parseRoute(hash: string): Route {
  const [path, query = ""] = (hash || "").replace(/^#\/?/, "").split("?");
  const view = (VIEWS as readonly string[]).includes(path) ? (path as View) : "overview";
  const farm = new URLSearchParams(query).get("farm");
  return { view, farm: farm || null };
}

export function routeHash(view: View, farm?: string | null): string {
  return `#/${view}${farm ? `?farm=${encodeURIComponent(farm)}` : ""}`;
}

export function useRoute(): [Route, (view: View, farm?: string | null) => void] {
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
  const go = (view: View, farm?: string | null) => {
    window.location.hash = routeHash(view, farm === undefined ? route.farm : farm);
  };
  return [route, go];
}
