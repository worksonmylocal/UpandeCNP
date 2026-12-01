import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RecordLink } from "./RecordLink";

type Row = Record<string, unknown>;
const d = (v: unknown) => (v ? String(v).slice(0, 10) : "—");

function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-[11px] font-medium uppercase tracking-wide text-[var(--sd-quiet)]">{title}</h3>
      {children}
    </section>
  );
}

/** Records that belong with this one, each opening in the modal in turn. */
export function Related({ doctype, related, variety }: { doctype: string; related: Record<string, any>; variety?: string }) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const crop = "";
  const versions = related.versions as Row[] | undefined;
  const calendars = related.calendars as Row[] | undefined;
  const cycles = related.cycles as { count?: number; by_status?: Record<string, number>; rows: Row[] } | undefined;
  return (
    <div className="grid gap-6" data-testid="related">
      {versions && (
        <Sub title="Versions">
          {versions.length === 0 ? (
            <p className="text-[13px] text-[var(--sd-quiet)]">No approved version yet. Approving the protocol makes the first one.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-[11px]">Version</TableHead>
                  <TableHead className="text-[11px]">No.</TableHead>
                  <TableHead className="text-[11px]">Status</TableHead>
                  <TableHead className="text-[11px]">Current</TableHead>
                  <TableHead className="text-[11px]">From</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {versions.map((v) => (
                  <TableRow key={String(v.name)}>
                    <TableCell><RecordLink doctype="Crop Protocol Version" name={String(v.name)} /></TableCell>
                    <TableCell className="tabular-nums">{String(v.version ?? "")}</TableCell>
                    <TableCell>{String(v.version_status ?? v.workflow_state ?? "—")}</TableCell>
                    <TableCell>{v.is_current ? <Badge variant="secondary">Current</Badge> : ""}</TableCell>
                    <TableCell className="tabular-nums">{d(v.effective_from)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Sub>
      )}
      {cycles && (
        <Sub title={doctype === "Crop Protocol" ? "Crop cycles on this protocol" : "Crop cycles"}>
          {cycles.rows.length === 0 ? (
            <p className="text-[13px] text-[var(--sd-quiet)]">No crop cycles yet.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b className="tabular-nums" data-testid="cycle-count">{cycles.count ?? cycles.rows.length}</b> crop cycle{(cycles.count ?? cycles.rows.length) === 1 ? "" : "s"}
                {cycles.by_status &&
                  Object.entries(cycles.by_status).map(([s, n]) => (
                    <span key={s} className="rounded-full bg-[var(--sd-bg-soft)] px-2.5 py-0.5 text-[12px]">{s} <b className="tabular-nums">{n}</b></span>
                  ))}
                {doctype === "Crop Protocol" && variety && (
                  <a className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-[var(--sd-ink)] hover:underline" href={`#/${encodeURIComponent(crop)}/flower-cycles?q=${encodeURIComponent(variety)}`}>
                    See them on the Crop Cycles page <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[11px]">Cycle</TableHead>
                    <TableHead className="text-[11px]">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cycles.rows.map((c) => (
                    <TableRow key={String(c.name)}>
                      <TableCell><RecordLink doctype="Crop Cycle" name={String(c.name)} /></TableCell>
                      <TableCell>{String(c.status ?? "—")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}
        </Sub>
      )}
      {calendars && calendars.length > 0 && (
        <Sub title="Planting calendars">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-[11px]">Calendar</TableHead>
                <TableHead className="text-[11px]">Block</TableHead>
                <TableHead className="text-[11px]">Status</TableHead>
                <TableHead className="text-[11px]">Planting</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {calendars.map((c) => (
                <TableRow key={String(c.name)}>
                  <TableCell><RecordLink doctype="Planting Calendar" name={String(c.name)} /></TableCell>
                  <TableCell>{String(c.block ?? "—")}</TableCell>
                  <TableCell>{String(c.calendar_status ?? "—")}</TableCell>
                  <TableCell className="tabular-nums">{d(c.planting_date)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Sub>
      )}
    </div>
  );
}
