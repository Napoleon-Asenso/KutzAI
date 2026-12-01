import type { ReactNode } from "react";
import styles from "./Card.module.css";

export type CardVariant = "default" | "elevated" | "subtle";

export interface CardProps {
  variant?: CardVariant;
  className?: string;
  children: ReactNode;
}

export function Card({
  variant = "default",
  className = "",
  children,
}: CardProps) {
  return (
    <div
      className={[
        styles.card,
        variant === "elevated" ? styles.elevated : "",
        variant === "subtle" ? styles.subtle : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </div>
  );
}
