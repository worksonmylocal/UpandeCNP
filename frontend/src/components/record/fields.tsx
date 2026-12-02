import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { DatePicker } from "@/components/DatePicker";
import { Button } from "@/components/ui/button";
import { CheckCircle } from "@/components/ui/check-circle";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { searchLinks, type FieldMeta } from "@/lib/record-api";
import { cn } from "@/lib/utils";
import { RecordLink } from "./RecordLink";
import { formatValue, hasValue, MODAL_DOCTYPES, titleOf } from "./layout";

const NONE = "__none__";
export interface Choice {
  value: string;
  label: string;
}

/** A Link field's value: an in-app link when the doctype has a modal, else its title as text. */
export function LinkValue({ doctype, value, titles }: { doctype: string; value: string; titles: Record<string, string> }) {
  const shown = titleOf(titles, doctype, value);
  if (MODAL_DOCTYPES.has(doctype)) {
    return (
      <RecordLink doctype={doctype} name={value} title={shown !== value ? value : undefined}>
        {shown}
      </RecordLink>
    );
  }
  return <span title={shown !== value ? value : undefined}>{shown}</span>;
}

/** A value in view mode. */
export function FieldValue({ field, value, titles }: { field: Pick<FieldMeta, "fieldtype" | "options" | "precision">; value: unknown; titles: Record<string, string> }) {
  if (!hasValue(value)) return <span className="text-[var(--sd-quiet)]">—</span>;
  if (field.fieldtype === "Link" && field.options) return <LinkValue doctype={field.options} value={String(value)} titles={titles} />;
  if (["Small Text", "Text", "Long Text", "Text Editor"].includes(field.fieldtype)) {
    return <span className="whitespace-pre-wrap">{String(value).replace(/<[^>]+>/g, "")}</span>;
  }
  return <span className={["Int", "Float", "Currency", "Percent"].includes(field.fieldtype) ? "tabular-nums" : undefined}>{formatValue(field, value)}</span>;
}

/** Type-ahead over a doctype's records, through the framework's own link search (permission-checked). */
export function LinkPicker({
  doctype,
  value,
  onChange,
  titles,
  className,
  placeholder = "Select…",
}: {
  doctype: string;
  value: string;
  onChange: (next: string) => void;
  titles?: Record<string, string>;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<{ value: string; description?: string }[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      void searchLinks(doctype, term).then((r) => {
        if (mine === seq.current) setHits(r);
      });
    }, term ? 200 : 0);
    return () => clearTimeout(t);
  }, [open, term, doctype]);
  const shown = value ? titleOf(titles ?? {}, doctype, value) : "";
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setTerm(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={cn("h-9 w-full justify-between gap-2 px-3 font-normal", className)}>
          <span className={cn("truncate text-left", !value && "text-[var(--sd-quiet)]")}>{shown || placeholder}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--sd-quiet)]" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(26rem,90vw)] p-2">
        <div className="flex items-center gap-2 px-1 pb-2">
          <Search className="h-3.5 w-3.5 text-[var(--sd-quiet)]" />
          <Input autoFocus value={term} placeholder="Type to search…" className="h-8" onChange={(e) => setTerm(e.target.value)} />
        </div>
        <div role="listbox" className="max-h-64 overflow-y-auto">
          {value && (
            <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-[12.5px] text-[var(--sd-quiet)] hover:bg-[var(--sd-bg-soft)]" onClick={() => { onChange(""); setOpen(false); }}>
              Clear
            </button>
          )}
          {hits.length === 0 && <p className="px-2 py-3 text-[12.5px] text-[var(--sd-quiet)]">Nothing found.</p>}
          {hits.map((h) => (
            <button
              key={h.value}
              type="button"
              role="option"
              aria-selected={h.value === value}
              className={cn("flex w-full flex-col rounded-md px-2 py-1.5 text-left text-[13px] text-[var(--sd-ink)] hover:bg-[var(--sd-bg-soft)]", h.value === value && "font-medium")}
              onClick={() => { onChange(h.value); setOpen(false); }}
            >
              <span>{h.value}</span>
              {h.description && <span className="text-[11.5px] text-[var(--sd-quiet)]">{h.description.split(",")[0]}</span>}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SelectField({ value, onChange, choices, className, label }: { value: string; onChange: (v: string) => void; choices: Choice[]; className?: string; label?: string }) {
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger className={className} aria-label={label}>
        <SelectValue placeholder="Select…" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>—</SelectItem>
        {choices.filter((c) => c.value !== "").map((c) => (
          <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export interface InputSpec {
  fieldname: string;
  label: string;
  fieldtype: string;
  options?: string | null;
  choices?: Choice[];
}

/** The right control for a field's type. `compact` is for table cells. */
export function FieldInput({
  spec,
  value,
  onChange,
  titles,
  compact,
}: {
  spec: InputSpec;
  value: unknown;
  onChange: (next: unknown) => void;
  titles?: Record<string, string>;
  compact?: boolean;
}) {
  const h = compact ? "h-8 text-[13px]" : undefined;
  const label = spec.label;
  switch (spec.fieldtype) {
    case "Check":
      return <CheckCircle checked={!!value} onCheckedChange={(v) => onChange(v ? 1 : 0)} label={label} />;
    case "Select":
      return <SelectField label={label} className={h} value={value == null ? "" : String(value)} onChange={onChange} choices={spec.choices ?? []} />;
    case "Date":
      return <DatePicker variant="field" aria-label={label} className={h} value={value ? String(value).slice(0, 10) : ""} onChange={(v) => onChange(v || null)} />;
    case "Link":
      return <LinkPicker doctype={spec.options ?? ""} value={value ? String(value) : ""} onChange={(v) => onChange(v || null)} titles={titles} className={h} />;
    case "Int":
    case "Float":
    case "Currency":
    case "Percent":
      return <NumberInput label={label} className={h} value={value} onChange={onChange} int={spec.fieldtype === "Int"} />;
    case "Small Text":
    case "Text":
    case "Long Text":
    case "Text Editor":
      return <Textarea aria-label={label} rows={compact ? 1 : 3} className={compact ? "min-h-8 text-[13px]" : undefined} value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value)} />;
    default:
      return <Input aria-label={label} className={h} value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value)} />;
  }
}

/** Keeps what is being typed ("2." , "-") as text and reports the number; empty is null. */
function NumberInput({ value, onChange, int, className, label }: { value: unknown; onChange: (v: unknown) => void; int?: boolean; className?: string; label: string }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => {
    setText((t) => (Number(t) === Number(value ?? NaN) || (t === "" && value == null) ? t : value == null ? "" : String(value)));
  }, [value]);
  return (
    <Input
      aria-label={label}
      inputMode={int ? "numeric" : "decimal"}
      className={cn("tabular-nums", className)}
      value={text}
      onChange={(e) => {
        const t = e.target.value;
        if (!/^-?\d*\.?\d*$/.test(t) || (int && t.includes("."))) return;
        setText(t);
        onChange(t === "" || t === "-" || t === "." ? null : Number(t));
      }}
    />
  );
}
