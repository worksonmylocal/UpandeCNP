import { useEffect, useState } from "react";

/**
 * Which record the modal shows is in the hash query: `#/<crop>/<view>?open=Crop%20Protocol/110402-Carzan%20St`.
 * A refresh keeps it, a link shares it, and opening pushes a history entry so the back button closes it (or
 * steps back to the record it was opened from). Other query keys (the Farm / Block filter) are left alone.
 */

export interface OpenRecord {
  doctype: string;
  name: string;
}

function queryOf(hash: string): URLSearchParams {
  const i = hash.indexOf("?");
  return new URLSearchParams(i < 0 ? "" : hash.slice(i + 1));
}

/** The record named by a hash, or null. The name may itself contain a slash. */
export function parseOpen(hash: string): OpenRecord | null {
  const v = queryOf(hash).get("open");
  if (!v) return null;
  const i = v.indexOf("/");
  if (i <= 0 || i === v.length - 1) return null;
  return { doctype: v.slice(0, i), name: v.slice(i + 1) };
}

/** `hash` with the open record set (or removed with null); every other query key is kept. */
export function withOpen(hash: string, rec: OpenRecord | null): string {
  const i = hash.indexOf("?");
  const base = i < 0 ? hash : hash.slice(0, i);
  const q = queryOf(hash);
  if (rec) q.set("open", `${rec.doctype}/${rec.name}`);
  else q.delete("open");
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

/** The href that opens a record from the current page (so a middle-click or copied link works). */
export const openHref = (doctype: string, name: string, hash: string = window.location.hash || "#/") =>
  withOpen(hash, { doctype, name });

function announce() {
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function openRecord(doctype: string, name: string) {
  const h = openHref(doctype, name);
  if (h === window.location.hash) return;
  window.history.pushState({ rec: 1 }, "", h);
  announce();
}

export function closeRecord() {
  if (!parseOpen(window.location.hash)) return;
  if ((window.history.state as { rec?: number } | null)?.rec) {
    window.history.back(); // the entry openRecord pushed
    return;
  }
  window.history.replaceState(null, "", withOpen(window.location.hash, null));
  announce();
}

export function useOpenRecord(): OpenRecord | null {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener("hashchange", on);
    window.addEventListener("popstate", on);
    return () => {
      window.removeEventListener("hashchange", on);
      window.removeEventListener("popstate", on);
    };
  }, []);
  return parseOpen(hash);
}

/** Fired after the modal saved or ran an operation, so the list under it can reload its rows. */
export const RECORD_CHANGED = "cnp:record-changed";
export const announceChanged = (doctype: string, name: string) =>
  window.dispatchEvent(new CustomEvent(RECORD_CHANGED, { detail: { doctype, name } }));

export function useRecordChanged(cb: (doctype: string, name: string) => void) {
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ doctype: string; name: string }>).detail;
      cb(d.doctype, d.name);
    };
    window.addEventListener(RECORD_CHANGED, on);
    return () => window.removeEventListener(RECORD_CHANGED, on);
  }, [cb]);
}
