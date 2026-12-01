import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getScheduledPostsPageData } from "@/server/services/workspace-pages-service";
import styles from "./page.module.css";

export const metadata = buildSeoMetadata({
  title: "Scheduled Posts",
  description: "Plan short-form release cadence and download platform-ready clips.",
  path: "/scheduled-posts",
  indexable: false,
});

export const dynamic = "force-dynamic";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function ScheduledPostsPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/onboarding");
  }

  const data = await getScheduledPostsPageData();
  const now = new Date();
  const monthLabel = now.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const todayDate = now.getUTCDate();
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)
  ).getUTCDate();

  return (
    <DashboardShell
      workspaceName={data.workspace.name}
      planName={data.plan.name}
      availableCredits={data.credits.availableBalance}
      userName={data.user.name}
      userEmail={data.user.email}
    >
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Scheduled Posts</h1>
          <p className={styles.subtitle}>
            Plan your short-form release cadence and download platform-ready
            9:16 MP4, SRT, VTT, and thumbnail files.
          </p>
        </div>
        <Badge variant="neutral">Download-only in v1 (FR-077)</Badge>
      </div>

      <div className={styles.grid}>
        <Card>
          <div className={styles.calHeader}>
            <h2 className={styles.calTitle}>{monthLabel}</h2>
            <div className={styles.specRow}>
              <Badge variant="primary">Month</Badge>
              <Badge variant="neutral">Week</Badge>
            </div>
          </div>

          <div className={styles.weekdays} aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className={styles.daysGrid}>
            {Array.from({ length: daysInMonth }, (_, idx) => {
              const day = idx + 1;
              return (
                <div
                  key={day}
                  className={`${styles.dayCell} ${
                    day === todayDate ? styles.dayCellToday : ""
                  }`}
                >
                  <span>{day}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <div className={styles.asideStack}>
          <Card>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Queue</h2>
              <Badge variant="primary">{data.readyClips.length} Ready</Badge>
            </div>

            {data.readyClips.length === 0 ? (
              <p className={styles.emptyText}>
                No rendered clips in the queue yet. Render a 9:16 clip from a
                project cut list to stage it here.
              </p>
            ) : (
              <div className={styles.queueList}>
                {data.readyClips.map((clip) => (
                  <div key={clip.id} className={styles.queueItem}>
                    <span className={styles.queueTitle}>{clip.title}</span>
                    <span className={styles.emptyText}>
                      {Math.round(clip.durationMs / 1000)}s ·{" "}
                      {clip.targetPlatform}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>Export Details</h2>
              <Badge variant="neutral">{data.plan.maxResolution}</Badge>
            </div>
            <div className={styles.specRow}>
              <Badge variant="neutral">9:16 (1080×1920)</Badge>
              <Badge variant="neutral">30 FPS</Badge>
              <Badge variant="neutral">H.264 / AAC</Badge>
            </div>
            <p className={styles.emptyText}>
              Select a ready clip from the queue to inspect its hook, captions,
              and signed download links (MP4, SRT, VTT, JPG).
            </p>
            <div className={styles.actions}>
              <Button type="button" variant="secondary" size="sm" disabled>
                Download SRT/VTT
              </Button>
              <Button type="button" variant="primary" size="sm" disabled>
                Download MP4
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </DashboardShell>
  );
}
