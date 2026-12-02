import { Atom, Beaker } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The way into the chemistry views from the pages about what goes into a tank. */
export function ChemistryLink({ view }: { view: "products" | "fertigation" }) {
  const text = view === "products"
    ? "Each product can list the compounds it is made of. See any of them in 3D, or put products into the A and B tanks to check what clashes."
    : "Before a feed goes into the stock tanks, check which products can share a tank and what reaches the drippers.";
  return (
    <div className="flex flex-col gap-3 rounded-[var(--sd-radius-lg)] bg-[var(--sd-bg-soft)] px-4 py-3 shadow-[var(--sd-shadow-inset)] sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-[60ch] text-[12.5px] leading-relaxed text-[var(--sd-text)]">{text}</p>
      <div className="flex shrink-0 gap-2">
        <Button asChild size="sm" variant="outline"><a href="#/chemistry"><Atom className="h-3.5 w-3.5" /> Compounds in 3D</a></Button>
        <Button asChild size="sm"><a href="#/chemistry?tab=mix"><Beaker className="h-3.5 w-3.5" /> Mix lab</a></Button>
      </div>
    </div>
  );
}
