import { useMemo, useState } from "react";
import { Calendar as CalendarIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn, isoWeek, parseYmd, ymd } from "@/lib/utils";

export interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (next: string) => void;
  label?: string;
  className?: string;
  disabled?: boolean;
  /**
   * ``pill`` (default) is the borderless soft-shadow chip used across scouting,
   * reports and maps. ``field`` gives it a bordered box that matches the Select
   * dropdowns on form pages (see the Application Plan scheduling row).
   */
  variant?: "pill" | "field";
  /** Earliest selectable day, YYYY-MM-DD; earlier days are struck out. */
  min?: string;
  /** Latest selectable day, YYYY-MM-DD; later days are struck out. */
  max?: string;
  id?: string;
  /** Trigger text when there is no value. */
  placeholder?: string;
  /** Accessible name; falls back to ``label``. */
  "aria-label"?: string;
}

/** Borderless soft-shadow chip — the app-wide default look. */
const PILL_TRIGGER =
  "h-9 gap-2 rounded-full border-transparent bg-card px-4 text-xs font-medium tabular-nums text-foreground shadow-[var(--sd-shadow-1)] hover:bg-card hover:text-foreground hover:shadow-[var(--sd-shadow-2)] [&>svg]:text-[var(--sd-quiet)]";

/** Bordered box matching the Select dropdown triggers on form pages. */
const FIELD_TRIGGER =
  "h-9 gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium tabular-nums text-foreground shadow-sm hover:bg-background hover:text-foreground [&>svg]:text-[var(--sd-quiet)]";

/**
 * Compact shadcn-style date picker built on react-day-picker. Shows the ISO
 * week column on the left edge of the calendar — useful for crop scouting
 * which schedules by week — and renders the value as
 * ``YYYY-MM-DD · Wxx`` in the trigger button.
 */
export function DatePicker({
  value,
  onChange,
  label,
  className,
  disabled,
  variant = "pill",
  min,
  max,
  id,
  placeholder = "Pick a date",
  "aria-label": ariaLabel,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const date = useMemo(() => (value ? parseYmd(value) : undefined), [value]);
  const minDate = useMemo(() => (min ? parseYmd(min) : undefined), [min]);
  const maxDate = useMemo(() => (max ? parseYmd(max) : undefined), [max]);
  const display = useMemo(() => {
    if (!date) return placeholder;
    const wk = isoWeek(date);
    return `${value} · W${wk}`;
  }, [date, value, placeholder]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className={cn(
            variant === "field" ? FIELD_TRIGGER : PILL_TRIGGER,
            "justify-start",
            !date && "text-muted-foreground",
            className,
          )}
          aria-label={ariaLabel ?? label}
        >
          <CalendarIcon className="h-3.5 w-3.5" />
          {display}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          defaultMonth={date}
          selected={date}
          disabled={[
            ...(minDate ? [{ before: minDate }] : []),
            ...(maxDate ? [{ after: maxDate }] : []),
          ]}
          onSelect={(d) => {
            if (d) {
              onChange(ymd(d));
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
