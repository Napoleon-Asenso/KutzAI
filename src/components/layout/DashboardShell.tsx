import Link from "next/link";
import type { ReactNode } from "react";
import { EmailVerificationCard } from "@/components/auth/EmailVerificationCard";
import { Button } from "@/components/ui/Button";
import { FluxLogo, LogOutIcon } from "@/components/ui/Icons";
import { type WorkspaceView } from "@/lib/workspace/views";
import { logoutAction } from "@/server/actions/auth";
import { DashboardNav } from "./DashboardNav";
import { NotificationBell } from "./NotificationBell";
import { TopbarAvatarMenu } from "./TopbarAvatarMenu";
import { TopbarSearch } from "./TopbarSearch";
import styles from "./DashboardShell.module.css";

interface DashboardShellProps {
  workspaceName: string;
  planName: string;
  availableCredits: number;
  userName: string | null;
  userEmail: string;
  userImage: string | null;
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

/**
 * Only http(s) images can reach the avatar. A stored image field is provider
 * supplied, so reject anything that is not a plain web URL before it is used
 * as a CSS background.
 */
function getSafeImageUrl(image: string | null): string | null {
  if (!image) {
    return null;
  }

  try {
    const parsed = new URL(image);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

interface UserAvatarProps {
  image: string | null;
  label: string;
  initials: string;
}

function UserAvatar({ image, label, initials }: UserAvatarProps) {
  const imageUrl = getSafeImageUrl(image);

  return (
    <span
      className={imageUrl ? `${styles.avatar} ${styles.avatarPhoto}` : styles.avatar}
      role="img"
      aria-label={label}
      title={label}
      style={
        imageUrl
          ? { backgroundImage: `url(${JSON.stringify(imageUrl)})` }
          : undefined
      }
    >
      {imageUrl ? null : initials}
    </span>
  );
}

export function DashboardShell({
  workspaceName,
  planName,
  availableCredits,
  userName,
  userEmail,
  userImage,
  emailVerified,
  csrfToken,
  activeView,
  children,
}: DashboardShellProps) {
  const initials = getInitials(userName, userEmail);
  const displayName = userName ?? userEmail;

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
          <div className={styles.userRow}>
            <UserAvatar
              image={userImage}
              label={`Signed in as ${displayName}. ${workspaceName}, ${planName} plan`}
              initials={initials}
            />
            <form action={logoutAction} className={styles.signOutForm}>
              <input type="hidden" name="csrfToken" value={csrfToken} />
              <Button type="submit" variant="ghost" size="sm" fullWidth>
                <LogOutIcon />
                <span>Sign out</span>
              </Button>
            </form>
          </div>
        </div>
      </aside>

      <div className={styles.contentWrap}>
        <header className={styles.topbar}>
          <div className={styles.topbarLeft}>
            <TopbarSearch />
          </div>

          <div className={styles.topbarRight}>
            <NotificationBell csrfToken={csrfToken} />
            <div className={styles.userCluster}>
              <TopbarAvatarMenu
                imageUrl={getSafeImageUrl(userImage)}
                initials={initials}
                displayName={displayName}
                availableCredits={availableCredits}
              />
            </div>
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
