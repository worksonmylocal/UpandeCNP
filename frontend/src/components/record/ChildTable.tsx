import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Doc, FieldMeta } from "@/lib/record-api";
import { FieldInput, FieldValue } from "./fields";
import { EDITABLE_TYPES, labelOf, tableColumns } from "./layout";

const NUMERIC = ["Int", "Float", "Currency", "Percent"];

/** A child table as a tidy table; in edit mode its cells are editable and rows can be added and removed. */
export function ChildTable({
  label,
  childDoctype,
  parentField,
  fields,
  rows,
  titles,
  editing,
  onChange,
}: {
  label: string;
  childDoctype: string;
  parentField: string;
  fields: FieldMeta[];
  rows: Doc[];
  titles: Record<string, string>;
  editing: boolean;
  onChange: (rows: Doc[]) => void;
}) {
  const cols = tableColumns(fields);
  const editableCol = (f: FieldMeta) => !f.read_only && EDITABLE_TYPES.includes(f.fieldtype) && f.fieldtype !== "Table";
  const setCell = (i: number, key: string, v: unknown) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  const remove = (i: number) => onChange(rows.filter((_, j) => j !== i).map((r, j) => ({ ...r, idx: j + 1 })));
  const add = () => {
    const blank: Doc = { doctype: childDoctype, parentfield: parentField, idx: rows.length + 1 };
    for (const c of fields) if (c.default != null && c.default !== "" && !(c.fieldname in blank) && !c.fieldtype.endsWith("Break")) blank[c.fieldname] = c.fieldtype === "Check" || NUMERIC.includes(c.fieldtype) ? Number(c.default) : c.default;
    onChange([...rows, blank]);
  };

  if (!rows.length && !editing) return <p className="py-2 text-[13px] text-[var(--sd-quiet)]">No rows.</p>;
  return (
    <div className="rounded-[var(--sd-radius-md,12px)] border border-[var(--sd-line)]" data-testid={`table-${parentField}`}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8 text-right text-[11px]">#</TableHead>
            {cols.map((c) => (
              <TableHead key={c.fieldname} className={`text-[11px] ${NUMERIC.includes(c.fieldtype) ? "text-right" : ""}`}>
                {labelOf(c)}
              </TableHead>
            ))}
            {editing && <TableHead className="w-8" />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={String(r.name ?? `new-${i}`)}>
              <TableCell className="text-right text-[12px] text-[var(--sd-quiet)] tabular-nums">{i + 1}</TableCell>
              {cols.map((c) => (
                <TableCell key={c.fieldname} className={`py-1.5 text-[13px] ${NUMERIC.includes(c.fieldtype) ? "text-right" : ""}`}>
                  {editing && editableCol(c) ? (
                    <FieldInput
                      compact
                      spec={{ fieldname: c.fieldname, label: labelOf(c), fieldtype: c.fieldtype, options: c.options, choices: c.choices?.map((x) => ({ value: x, label: x })) }}
                      value={r[c.fieldname]}
                      titles={titles}
                      onChange={(v) => setCell(i, c.fieldname, v)}
                    />
                  ) : (
                    <FieldValue field={c} value={r[c.fieldname]} titles={titles} />
                  )}
                </TableCell>
              ))}
              {editing && (
                <TableCell className="py-1.5">
                  <button type="button" aria-label={`Remove row ${i + 1}`} className="rounded p-1 text-[var(--sd-quiet)] hover:bg-[var(--sd-bg-soft)] hover:text-[var(--sd-ink)]" onClick={() => remove(i)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && (
        <div className="border-t border-[var(--sd-line)] p-2">
          <Button type="button" variant="ghost" size="sm" onClick={add}>
            <Plus className="h-3.5 w-3.5" /> Add row to {label.replace(/_/g, " ").toLowerCase()}
          </Button>
        </div>
      )}
    </div>
  );
}
