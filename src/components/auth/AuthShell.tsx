import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import styles from "./AuthShell.module.css";

export type AuthMode = "signin" | "signup" | "recovery";

interface AuthShellProps {
  mode: AuthMode;
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthShell({ mode, title, subtitle, children }: AuthShellProps) {
  return (
    <main id="main-content" className={styles.shell} data-auth-shell>
      <header className={styles.topBar}>
        <Link href="/" className={styles.brand}>
          fluxAi
        </Link>
        {mode !== "signin" ? (
          <Link href="/login" className={styles.headerLink}>
            Sign in
          </Link>
        ) : null}
      </header>

      <div className={styles.cardWrap}>
        <Card className={styles.card}>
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
