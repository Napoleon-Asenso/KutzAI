import Link from "next/link";
import type { ReactNode } from "react";
import { EmailVerificationCard } from "@/components/auth/EmailVerificationCard";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  BellIcon,
  FluxLogo,
  LogOutIcon,
  SearchIcon,
} from "@/components/ui/Icons";
import {
  WORKSPACE_VIEW_META,
  type WorkspaceView,
} from "@/lib/workspace/views";
import { logoutAction } from "@/server/actions/auth";
import { DashboardNav } from "./DashboardNav";
import styles from "./DashboardShell.module.css";

interface DashboardShellProps {
  workspaceName: string;
  planName: string;
  availableCredits: number;
  userName: string | null;
  userEmail: string;
  emailVerified: boolean;
  csrfToken: string;
  activeView: WorkspaceView;
  children: ReactNode;
}

function getInitials(name: string | null, email: string): string {
  const source = (name ?? email).trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function DashboardShell({
  workspaceName,
  planName,
  availableCredits,
  userName,
  userEmail,
  emailVerified,
  csrfToken,
  activeView,
  children,
}: DashboardShellProps) {
  const initials = getInitials(userName, userEmail);
  const pageTitle = WORKSPACE_VIEW_META[activeView].title;

  return (
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarTop}>
          <Link href="/#" className={styles.brand}>
            <FluxLogo size={32} />
            <span>fluxAi</span>
          </Link>

          <DashboardNav activeView={activeView} />
        </div>

        <div className={styles.sidebarFooter}>
          <div className={styles.workspaceMeta}>
            <span className={styles.workspaceName}>{workspaceName}</span>
            <span className={styles.workspaceRole}>{planName} plan</span>
          </div>
          <form action={logoutAction}>
            <input type="hidden" name="csrfToken" value={csrfToken} />
            <Button type="submit" variant="ghost" size="sm" fullWidth>
              <LogOutIcon />
              <span>Sign out</span>
            </Button>
          </form>
        </div>
      </aside>

      <div className={styles.contentWrap}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <p className={styles.topbarTitle}>{pageTitle}</p>
            <div className={styles.searchWrap}>
              <SearchIcon />
              <label htmlFor="dashboard-search" className="skip-link">
                Search projects
              </label>
              <input
                id="dashboard-search"
                type="search"
                placeholder="Search projects by title, URL, or author..."
                className={styles.searchInput}
                disabled
                aria-label="Search projects (available once projects exist)"
              />
            </div>
          </div>

          <div className={styles.topbarRight}>
            <Badge variant="primary">{availableCredits} credits</Badge>
            <span
              className={styles.iconBtn}
              aria-label="Notifications"
              title="No notifications"
            >
              <BellIcon />
            </span>
            <span
              className={styles.avatar}
              title={userName ?? userEmail}
              aria-label={`Signed in as ${userName ?? userEmail}`}
            >
              {initials}
            </span>
          </div>
        </header>

        <main id="main-content" className={styles.main} tabIndex={0}>
          {!emailVerified ? (
            <div className={styles.verificationWrap}>
              <EmailVerificationCard email={userEmail} csrfToken={csrfToken} />
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
}
