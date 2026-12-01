import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** Small shared pieces for record pages and dialogs (machines, silage): a tone chip, an empty note, a
 * labelled field and a problems list. */

export function Chip({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-[var(--sd-radius-pill)] px-2 py-0.5 text-[11px] font-medium tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const TONE = {
  ok: "bg-[var(--sd-alert-ok)] text-[var(--sd-sev-moderate)]",
  warn: "bg-[var(--sd-alert-warn)] text-[var(--sd-sev-high)]",
  bad: "bg-[var(--sd-alert-error)] text-[var(--sd-data-red)]",
  quiet: "bg-[var(--sd-bg-soft)] text-[var(--sd-quiet)]",
} as const;

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-8 text-center text-[13px] text-[var(--sd-quiet)]">{children}</p>;
}

/** Today minus n days, YYYY-MM-DD. */
export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** A labelled dialog field. */
export function Field({ id, label, hint, className, children }: {
  id?: string;
  label: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-[12px] text-[var(--sd-quiet)]">{hint}</p>}
    </div>
  );
}

export function Problems({ show, items }: { show: boolean; items: string[] }) {
  if (!show || !items.length) return null;
  return (
    <ul role="alert" className="list-disc space-y-0.5 pl-5 text-[12.5px] text-[var(--sd-data-red)]">
      {items.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );
}
