import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { FluxLogo } from "@/components/ui/Icons";
import styles from "./AuthShell.module.css";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  return (
    <main id="main-content" className={styles.shell}>
      <Link href="/#" className={styles.brand}>
        <FluxLogo size={32} />
        <span>fluxAi</span>
      </Link>

      <div className={styles.cardWrap}>
        <Card variant="elevated" className={styles.card}>
          <div className={styles.header}>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
          {children}
        </Card>
      </div>
    </main>
  );
}
