import Link from "next/link";
import type { ComponentType } from "react";
import {
  CalendarDaysIcon,
  ChartIcon,
  FolderOpenIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SparklesIcon,
} from "@/components/ui/Icons";
import {
  getWorkspaceViewHref,
  WORKSPACE_VIEW_META,
  type WorkspaceView,
} from "@/lib/workspace/views";
import styles from "./DashboardShell.module.css";

const NAV_ITEMS = [
  { view: "dashboard", icon: LayoutDashboardIcon },
  { view: "editor", icon: SparklesIcon },
  { view: "scheduled-posts", icon: CalendarDaysIcon },
  { view: "analytics", icon: ChartIcon },
  { view: "assets", icon: FolderOpenIcon },
  { view: "settings", icon: SettingsIcon },
] as const satisfies ReadonlyArray<{
  view: WorkspaceView;
  icon: ComponentType;
}>;

interface DashboardNavProps {
  activeView: WorkspaceView;
}

export function DashboardNav({ activeView }: DashboardNavProps) {
  return (
    <nav aria-label="Workspace navigation" className={styles.navList}>
      {NAV_ITEMS.map((item) => {
        const isActive = activeView === item.view;
        const Icon = item.icon;
        return (
          <Link
            key={item.view}
            href={getWorkspaceViewHref(item.view)}
            aria-current={isActive ? "page" : undefined}
            className={`${styles.navLink} ${isActive ? styles.navLinkActive : ""}`}
          >
            <Icon />
            <span>{WORKSPACE_VIEW_META[item.view].title}</span>
          </Link>
        );
      })}
    </nav>
  );
}
