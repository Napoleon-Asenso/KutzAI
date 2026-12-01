"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDaysIcon,
  ChartIcon,
  FolderOpenIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SparklesIcon,
} from "@/components/ui/Icons";
import styles from "./DashboardShell.module.css";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/editor", label: "AI Editor", icon: SparklesIcon },
  { href: "/scheduled-posts", label: "Scheduled Posts", icon: CalendarDaysIcon },
  { href: "/analytics", label: "Analytics", icon: ChartIcon },
  { href: "/assets", label: "Assets", icon: FolderOpenIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Workspace navigation" className={styles.navList}>
      {NAV_ITEMS.map((item) => {
        const isActive = pathname === item.href;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={`${styles.navLink} ${isActive ? styles.navLinkActive : ""}`}
          >
            <Icon />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
