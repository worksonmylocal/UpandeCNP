import { lazy, Suspense } from "react";
import { useOpenRecord } from "@/lib/open-record";
import { MODAL_DOCTYPES } from "./layout";

const RecordModal = lazy(() => import("./RecordModal").then((m) => ({ default: m.RecordModal })));

/**
 * Mounted once, in the App: shows the record named by `?open=<doctype>/<name>` in the hash, on whatever page
 * the user is on. Keyed by the record, so opening another one from inside it starts it clean. The modal's code
 * is fetched the first time something is opened.
 */
export function RecordHost() {
  const rec = useOpenRecord();
  if (!rec || !MODAL_DOCTYPES.has(rec.doctype)) return null;
  return (
    <Suspense fallback={null}>
      <RecordModal key={`${rec.doctype}/${rec.name}`} doctype={rec.doctype} name={rec.name} />
    </Suspense>
  );
}
