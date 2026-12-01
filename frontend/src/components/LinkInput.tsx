import { useEffect, useId, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { searchLink } from "@/lib/frappe";

/** A Link field: type to search the doctype (the desk's own permission-checked search), pick from the list. */
export function LinkInput({ doctype, value, onChange, label, placeholder, className }: {
  doctype: string;
  value: string | null;
  onChange: (next: string | null) => void;
  label: string;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  const [term, setTerm] = useState(value ?? "");
  const [options, setOptions] = useState<string[]>([]);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => setTerm(value ?? ""), [value]);
  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void searchLink(doctype, term).then((r) => setOptions(r ? r.map((o) => o.value) : []));
    }, 200);
    return () => window.clearTimeout(timer.current);
  }, [doctype, term]);
  return (
    <>
      <Input aria-label={label} list={id} className={className} placeholder={placeholder ?? doctype} value={term}
        onChange={(e) => setTerm(e.target.value)} onBlur={() => onChange(term.trim() || null)} />
      <datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist>
    </>
  );
}
