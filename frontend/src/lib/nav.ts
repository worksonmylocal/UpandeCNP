import { BookOpenCheck, ClipboardCheck, LayoutDashboard, Leaf, Package, PencilLine, SlidersHorizontal, Sprout } from "lucide-react";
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
  applications: "Applications",
  stock: "Stock & Requests",
  leaf: "Leaf Analysis",
  corrections: "Corrections",
  settings: "Settings",
};

const ICONS: Record<View, IconType> = {
  overview: LayoutDashboard,
  programmes: Sprout,
  plans: BookOpenCheck,
  applications: ClipboardCheck,
  stock: Package,
  leaf: Leaf,
  corrections: PencilLine,
  settings: SlidersHorizontal,
};

const GROUPS: { label: string; views: View[] }[] = [
  { label: "Overview", views: ["overview"] },
  { label: "Planning", views: ["programmes", "plans"] },
  { label: "In the field", views: ["applications", "stock", "corrections"] },
  { label: "Agronomy", views: ["leaf"] },
  { label: "Setup", views: ["settings"] },
];

/** The pages built so far; the sidebar lists only these (no empty screens). */
export const READY: View[] = ["overview", "settings"];

/** Settings only for those who may change them (hidden, not greyed). */
export function navGroups(canManage: boolean): NavGroup[] {
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.views.filter((v) => READY.includes(v) && (v !== "settings" || canManage)).map((v) => ({ view: v, label: LABELS[v], icon: ICONS[v] })),
  })).filter((g) => g.items.length > 0);
}

