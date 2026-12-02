import { useCallback, useEffect, useState } from "react";
import { AppSidebar } from "@/components/AppSidebar";
import { ToastProvider } from "@/components/Toast";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PageSkeleton } from "@/components/Loading";
import { getBootstrap, isError, type Boot } from "@/lib/api";
import { READY } from "@/lib/nav";
import { useRoute, type View } from "@/lib/router";
import { Overview } from "@/pages/Overview";
import { Settings } from "@/pages/Settings";
import { RecordsPage } from "@/pages/RecordsPage";
import { Blocks } from "@/pages/Blocks";
import { Attendance } from "@/pages/Attendance";
import { Labour } from "@/pages/Labour";
import { Programmes } from "@/pages/Programmes";
import { RecordHost } from "@/components/record/RecordHost";
import { RECORD_PAGES } from "@/lib/pages";
import { LeafRadar } from "@/components/LeafRadar";
import { Chemistry } from "@/pages/Chemistry";
import { ChemistryLink } from "@/components/chem/ChemistryLink";

type State = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; boot: Boot };

export function App() {
  const [route, go] = useRoute();
  const [state, setState] = useState<State>({ status: "loading" });
  const load = useCallback(() => {
    setState({ status: "loading" });
    void getBootstrap().then((r) => setState(isError(r) ? { status: "error", error: r.error } : { status: "ready", boot: r }));
  }, []);
  useEffect(load, [load]);

  const boot = state.status === "ready" ? state.boot : null;
  // a farm the user may not see (or none) falls back to every farm they may see
  const farm = boot && route.farm && boot.farms.includes(route.farm) ? route.farm : null;
  let view: View = READY.includes(route.view) ? route.view : "overview";
  if (view === "settings" && boot && !boot.can_manage) view = "overview";

  let main: React.ReactNode;
  if (state.status === "loading") main = <PageSkeleton title="Crop Nutrition" eyebrow="Crop Nutrition" />;
  else if (state.status === "error")
    main = (
      <div className="p-8 text-sm text-[var(--sd-muted)]">
        {state.error} <button type="button" className="underline" onClick={load}>Try again</button>
      </div>
    );
  else if (view === "settings") main = <Settings />;
  else if (view === "blocks") main = <Blocks farm={farm} productionUrl={state.boot.production_url} />;
  else if (view === "attendance") main = <Attendance farm={farm} />;
  else if (view === "labour") main = <Labour boot={state.boot} farm={farm} onFarm={(f) => go("labour", f)} />;
  else if (view === "programmes") main = <Programmes boot={state.boot} farm={farm} p={route.p} go={(p) => go("programmes", undefined, p)} />;
  else if (view === "leaf") main = <RecordsPage key={view} def={RECORD_PAGES.leaf!} farm={farm} intro={<LeafRadar farm={farm} />} />;
  else if (view === "chemistry") main = <Chemistry />;
  else if (view === "products" || view === "fertigation")
    main = <RecordsPage key={view} def={RECORD_PAGES[view]!} farm={farm} intro={<ChemistryLink view={view} />} />;
  else if (RECORD_PAGES[view]) main = <RecordsPage key={view} def={RECORD_PAGES[view]!} farm={farm} />;
  else main = <Overview boot={state.boot} farm={farm} onFarm={(f) => go("overview", f)} />;

  return (
    <TooltipProvider delayDuration={200}>
      <ToastProvider>
        <SidebarProvider>
          <AppSidebar view={view} farm={farm} farms={boot?.farms ?? []} onFarm={(f) => go(view, f)} canManage={!!boot?.can_manage} productionUrl={boot?.production_url ?? "/production_app"}
            onNavigate={(v) => go(v)} />
          <SidebarInset className="min-w-0">{main}</SidebarInset>
        </SidebarProvider>
        {/* Any record opens here (?open=<doctype>/<name>): the doctypes are the backend, the work is in the app. */}
        <RecordHost />
      </ToastProvider>
    </TooltipProvider>
  );
}
