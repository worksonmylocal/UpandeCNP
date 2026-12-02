import {
  Atom, BookOpenCheck, CalendarDays, Droplets, ClipboardCheck, FlaskConical, HardHat, LayoutDashboard, Leaf, LayoutGrid, Package, PencilLine,
  Ruler, Settings, Sprout, UserRoundCheck, Wallet, Warehouse,
} from "lucide-react";
import type { View } from "@/lib/router";

type IconType = React.ComponentType<{ className?: string }>;

export interface NavItem {
  view: View;
  label: string;
  icon: IconType;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const LABELS: Record<View, string> = {
  overview: "Overview",
  programmes: "Programmes",
  plans: "Block Plans",
  budgets: "Budgets",
  applications: "Applications",
  "store-requests": "Store Requests",
  corrections: "Corrections",
  attendance: "Attendance",
  labour: "Labour",
  leaf: "Leaf Analysis",
  calendars: "Nutrition Calendars",
  profiles: "Nutrition Profiles",
  norms: "Leaf Norms",
  fertigation: "Fertigation",
  chemistry: "Chemistry",
  blocks: "Blocks",
  products: "Fertiliser Products",
  settings: "Settings",
};

const ICONS: Record<View, IconType> = {
  overview: LayoutDashboard, programmes: Sprout, plans: BookOpenCheck, budgets: Wallet, applications: ClipboardCheck,
  "store-requests": Warehouse, corrections: PencilLine, attendance: UserRoundCheck, labour: HardHat, leaf: Leaf, calendars: CalendarDays,
  profiles: FlaskConical, norms: Ruler, fertigation: Droplets, chemistry: Atom, blocks: LayoutGrid, products: Package, settings: Settings,
};

const GROUPS: { label: string; views: View[] }[] = [
  { label: "Overview", views: ["overview"] },
  { label: "Planning", views: ["programmes", "plans", "budgets"] },
  { label: "In the field", views: ["applications", "store-requests", "corrections", "attendance", "labour"] },
  { label: "Agronomy", views: ["leaf", "calendars", "profiles", "norms", "fertigation", "chemistry"] },
  { label: "From production", views: ["blocks"] },
  { label: "Setup", views: ["products", "settings"] },
];

/** The pages built; the sidebar lists only these (no empty screens). */
export const READY: View[] = GROUPS.flatMap((g) => g.views);

/** Settings only for those who may change them (hidden, not greyed). */
export function navGroups(canManage: boolean): NavGroup[] {
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.views.filter((v) => READY.includes(v) && (v !== "settings" || canManage)).map((v) => ({ view: v, label: LABELS[v], icon: ICONS[v] })),
  })).filter((g) => g.items.length > 0);
}
