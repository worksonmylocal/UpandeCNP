import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { RefreshButton } from "@/components/RefreshButton";
import { RowsSkeleton } from "@/components/Loading";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isError, listAttendance, type AttendanceRow } from "@/lib/api";

const today = () => new Date().toISOString().slice(0, 10);

/** The applicators' attendance, marked by their supervisors on the phone (kept as production's attendance). */
export function Attendance({ farm }: { farm: string | null }) {
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState<AttendanceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = () => {
    setLoading(true);
    void listAttendance(farm, date).then((r) => {
      setLoading(false);
      if (isError(r)) return setError(r.error);
      setError(null);
      setRows(r.rows);
    });
  };
  useEffect(load, [farm, date]); // eslint-disable-line react-hooks/exhaustive-deps
  const present = rows?.filter((r) => r.status === "Present").length ?? 0;
  return (
    <PageShell title="Attendance" eyebrow={farm ?? "Crop Nutrition"}
      description="Who was in the field on the day, as the supervisors marked them, and the block each was on."
      actions={<div className="flex items-center gap-2"><Input type="date" aria-label="Day" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value || today())} /><RefreshButton onClick={load} loading={loading} label="attendance" /></div>}>
      {error && <p className="mb-3 text-[13px] text-[var(--sd-data-red)]">{error}</p>}
      <Card>
        <CardContent className="pt-4">
          {rows === null ? <RowsSkeleton rows={6} /> : rows.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[var(--sd-muted)]">Nobody marked on this day.</p>
          ) : (
            <>
              <p className="mb-2 text-[12.5px] text-[var(--sd-muted)]">{present} present of {rows.length} marked.</p>
              <table className="w-full text-[12.5px]">
                <thead><tr className="text-left text-[11px] uppercase tracking-[0.1em] text-[var(--sd-quiet)]">
                  <th className="py-1.5 pr-3 font-medium">Applicator</th><th className="py-1.5 pr-3 font-medium">Status</th>
                  <th className="py-1.5 pr-3 font-medium">Farm</th><th className="py-1.5 pr-3 font-medium">Where</th><th className="py-1.5 pr-3 font-medium">Marked by</th>
                </tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.name} className="border-t border-[var(--sd-line)]">
                    <td className="py-2 pr-3 font-medium">{r.employee_name ?? r.employee}</td><td className="py-2 pr-3">{r.status}</td>
                    <td className="py-2 pr-3">{r.farm ?? "—"}</td><td className="py-2 pr-3">{r.note ?? "—"}</td><td className="py-2 pr-3">{r.marked_by ?? "—"}</td>
                  </tr>))}
                </tbody>
              </table>
            </>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}
