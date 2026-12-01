/**
 * The record modal's calls: the document with its form layout and operations (`api.record.record`), one
 * operation (`api.record.act`), a save (`frappe.client.save`, the whole document with `modified` so the
 * framework's own conflict check holds) and a workflow transition (`frappe.model.workflow.apply_workflow`).
 *
 * Unlike `call()` these keep what the server said when it refused: Frappe sends the user-facing text of a
 * `frappe.throw` in `_server_messages`, and the modal shows it in a toast word for word.
 */

import { requestFinished, requestStarted } from "@/lib/splash";
import { plainText } from "@/lib/plain-text";

export type Doc = Record<string, unknown> & { name?: string; doctype?: string; modified?: string; docstatus?: number };

export interface FieldMeta {
  fieldname: string;
  label: string | null;
  fieldtype: string;
  options: string | null;
  choices?: string[];
  reqd: number;
  read_only: number;
  hidden: number;
  depends_on: string | null;
  mandatory_depends_on: string | null;
  read_only_depends_on: string | null;
  description: string | null;
  precision: string | number | null;
  in_list_view: number;
  columns: number;
  collapsible: number;
  permlevel: number;
  default: string | null;
}

export interface RecordMeta {
  title_field: string | null;
  is_submittable: number;
  fields: FieldMeta[];
  tables: Record<string, { doctype: string; fields: FieldMeta[] }>;
}

export interface PromptField {
  fieldname: string;
  label: string;
  fieldtype: string;
  reqd?: number;
  default?: unknown;
  options?: string | { value: string; label: string }[] | null;
  description?: string | null;
}

export interface Operation {
  key: string;
  label: string;
  tone: "default" | "danger";
  confirm: string | null;
  fields: PromptField[];
  about: string | null;
}

export interface WorkflowInfo {
  name: string;
  state_field: string;
  state: string | null;
  transitions: { action: string; next_state: string }[];
}

export interface RecordPayload {
  doctype: string;
  name: string;
  doc: Doc;
  /** A blank record opened with name "new": not saved yet. */
  is_new?: boolean;
  meta: RecordMeta;
  titles: Record<string, string>;
  perms: Record<"read" | "write" | "create" | "delete" | "submit" | "cancel", boolean>;
  workflow: WorkflowInfo | null;
  operations: Operation[];
  related: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

function csrf(): string {
  return window.CNP?.csrf_token || window.csrf_token || "";
}

/** The words of a refusal: `_server_messages` (what the user was meant to read), else the exception text. */
export function serverMessage(body: unknown, fallback: string): string {
  const b = (body ?? {}) as { _server_messages?: string; exception?: string; exc_type?: string; message?: unknown };
  if (typeof b._server_messages === "string") {
    try {
      const list = JSON.parse(b._server_messages) as string[];
      const texts = list
        .map((m) => {
          try {
            const o = JSON.parse(m) as { message?: string };
            return plainText(String(o.message ?? ""));
          } catch {
            return plainText(String(m));
          }
        })
        .filter(Boolean);
      if (texts.length) return texts.join("\n");
    } catch {
      /* fall through */
    }
  }
  if (typeof b.exception === "string" && b.exception) {
    const i = b.exception.indexOf(": ");
    return plainText(i >= 0 ? b.exception.slice(i + 2) : b.exception);
  }
  const m = b.message;
  if (m && typeof m === "object" && typeof (m as { error?: unknown }).error === "string") return String((m as { error: string }).error);
  return fallback;
}

export async function rpc<T>(method: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  requestStarted();
  try {
    const res = await fetch(`/api/method/${method}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-Frappe-CSRF-Token": csrf(), "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!res.ok) {
      const fallback =
        res.status === 403 || res.status === 401 ? "You are not allowed to do that, or your session has expired." : res.statusText || "The server refused that request.";
      return { ok: false, error: serverMessage(body, fallback) };
    }
    const message = body && typeof body === "object" && "message" in body ? (body as { message: unknown }).message : null;
    if (message && typeof message === "object" && typeof (message as { error?: unknown }).error === "string") {
      return { ok: false, error: (message as { error: string }).error };
    }
    return { ok: true, data: message as T };
  } catch {
    return { ok: false, error: "Network error: the request did not reach the server." };
  } finally {
    requestFinished();
  }
}

const REC = "upande_production.api.record.";

export const getRecord = (doctype: string, name: string) => rpc<RecordPayload>(REC + "record", { doctype, name });

export const runOperation = (doctype: string, name: string, action: string, args: Record<string, unknown>) =>
  rpc<{ message?: string; result?: unknown; action: string }>(REC + "act", { doctype, name, action, args: JSON.stringify(args) });

/** Save the whole document. The `modified` it carries is what the server checks against. */
export const saveDoc = (doc: Doc) => rpc<Doc>("frappe.client.save", { doc: JSON.stringify(doc) });

export const applyWorkflow = (doctype: string, name: string, action: string) =>
  rpc<Doc>("frappe.model.workflow.apply_workflow", { doc: JSON.stringify({ doctype, name }), action });

export interface ProtocolDiff {
  name: string;
  changes: { fieldname: string; label: string; stored: unknown; computed: unknown }[];
  error: string | null;
}
export const protocolDiff = (protocol: string) =>
  rpc<ProtocolDiff>("upande_production.summer_flowers.crop_protocol.protocol_recompute_diff", { protocol });
export const recalculateProtocol = (protocol: string) =>
  rpc<{ name: string; status: string }>("upande_production.summer_flowers.crop_protocol.recalculate", { protocol });

/** Link-field search, as every desk Link field does it (permission-checked by the framework). */
export async function searchLinks(doctype: string, txt: string): Promise<{ value: string; description?: string }[]> {
  const r = await rpc<{ value: string; description?: string }[]>("frappe.desk.search.search_link", { doctype, txt, page_length: 30 });
  return r.ok && Array.isArray(r.data) ? r.data : [];
}

/** The desk form for the same record: the footer's "Open in ERPNext" (the legacy route stays reachable). */
export const deskUrl = (doctype: string, name: string) =>
  `/desk/${doctype.toLowerCase().replace(/ /g, "-")}/${encodeURIComponent(name)}`;
