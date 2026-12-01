import type { ReactNode } from "react";
import styles from "./Badge.module.css";

export type BadgeVariant = "primary" | "neutral" | "success" | "warning" | "error";

export interface BadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
}

export function Badge({ variant = "neutral", children }: BadgeProps) {
  return <span className={`${styles.badge} ${styles[variant]}`}>{children}</span>;
}
