import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import styles from "./AuthShell.module.css";

export type AuthMode = "signin" | "signup" | "recovery";

interface AuthShellProps {
  mode: AuthMode;
  title: string;
  subtitle: string;
  notice?: { message: string; nextAction: string };
  children: ReactNode;
}

const HEADER_LINKS: Record<
  AuthMode,
  { href: string; label: string }
> = {
  signin: { href: "/login?mode=signup", label: "Create account" },
  signup: { href: "/login", label: "Sign in" },
  recovery: { href: "/login", label: "Back to sign in" },
};

export function AuthShell({
  mode,
  title,
  subtitle,
  notice,
  children,
}: AuthShellProps) {
  const headerLink = HEADER_LINKS[mode];

  return (
    <main id="main-content" className={styles.shell} data-auth-shell>
      <header className={styles.topBar}>
        <Link href="/" className={styles.brand}>
          fluxAi
        </Link>
        <Link href={headerLink.href} className={styles.headerLink}>
          {headerLink.label}
        </Link>
      </header>

      <div className={styles.cardWrap}>
        <Card className={styles.card}>
          <div className={styles.header}>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
          {notice ? (
            <div className={styles.errorBanner} role="alert">
              <span>{notice.message}</span>
              <span className={styles.errorMeta}>{notice.nextAction}</span>
            </div>
          ) : null}
          {children}
        </Card>
      </div>
    </main>
  );
}
