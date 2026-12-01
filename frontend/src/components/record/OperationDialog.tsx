import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { Operation, PromptField } from "@/lib/record-api";
import { FieldInput, type Choice } from "./fields";

function choicesOf(f: PromptField): Choice[] | undefined {
  if (Array.isArray(f.options)) return f.options;
  if (typeof f.options === "string" && f.fieldtype === "Select") return f.options.split("\n").map((o) => ({ value: o, label: o }));
  return undefined;
}

/** The prompt an operation asks before it runs (what `frappe.prompt` was on the desk form). */
export function OperationDialog({
  op,
  busy,
  onRun,
  onClose,
}: {
  op: Operation;
  busy: boolean;
  onRun: (values: Record<string, unknown>) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(op.fields.filter((f) => f.default != null).map((f) => [f.fieldname, f.default])),
  );
  const missing = op.fields.filter((f) => f.reqd && (values[f.fieldname] == null || values[f.fieldname] === ""));
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{op.label}</DialogTitle>
          {(op.about || op.confirm) && <DialogDescription>{op.confirm || op.about}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!missing.length) onRun(values);
          }}
        >
          {op.fields.map((f) => (
            <div key={f.fieldname} className="grid gap-1">
              <Label>{f.label}{f.reqd ? " *" : ""}</Label>
              <FieldInput
                spec={{ fieldname: f.fieldname, label: f.label, fieldtype: f.fieldtype, options: typeof f.options === "string" ? f.options : undefined, choices: choicesOf(f) }}
                value={values[f.fieldname]}
                onChange={(v) => setValues((s) => ({ ...s, [f.fieldname]: v }))}
              />
              {f.description && <p className="text-[11.5px] text-[var(--sd-quiet)]">{f.description}</p>}
            </div>
          ))}
          <div className="mt-1 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant={op.tone === "danger" ? "destructive" : "default"} disabled={busy || missing.length > 0}>
              {busy ? "Working…" : op.label}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
