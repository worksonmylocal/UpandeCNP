import { openHref, openRecord } from "@/lib/open-record";
import { cn } from "@/lib/utils";

/**
 * A link to a record that opens the app's own modal (never the desk form). It is a real anchor, so the address
 * can be copied or opened in a new tab; a plain click opens the modal in place.
 */
export function RecordLink({
  doctype,
  name,
  children,
  className,
  title,
}: {
  doctype: string;
  name: string;
  children?: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <a
      href={openHref(doctype, name)}
      title={title}
      className={cn("font-medium text-[var(--sd-ink)] hover:underline", className)}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openRecord(doctype, name);
      }}
    >
      {children ?? name}
    </a>
  );
}

/** Props for a table row that opens a record on click (keyboard too); clicks on links and buttons inside keep their own meaning. */
export function rowOpens(doctype: string, name: string) {
  return {
    className: "cursor-pointer",
    onClick: (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest("a,button,input,select,textarea,[role=combobox]")) return;
      openRecord(doctype, name);
    },
  };
}
