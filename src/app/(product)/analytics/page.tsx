import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getAnalyticsPageData } from "@/server/services/workspace-pages-service";
import styles from "./page.module.css";

export const metadata = buildSeoMetadata({
  title: "Analytics & Insights",
  description: "Track credit usage, clip renders, and deliverables in fluxAi.",
  path: "/analytics",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/onboarding");
  }

  const data = await getAnalyticsPageData();

  const creditPct =
    data.plan.monthlyCredits > 0
      ? Math.min(100, Math.round((data.usage.creditsUsed / data.plan.monthlyCredits) * 100))
      : 0;
  const exportPct =
    data.plan.maxClipExports > 0
      ? Math.min(100, Math.round((data.usage.clipExportsUsed / data.plan.maxClipExports) * 100))
      : 0;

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
          <h1 className={styles.title}>Analytics & Insights</h1>
          <p className={styles.subtitle}>
            Track workspace credit usage, rendered clips, and{" "}
            <code>.docx</code> deliverables across your current billing period.
          </p>
        </div>
        <Badge variant="neutral">Current Period · {data.plan.name}</Badge>
      </div>

      <section aria-label="Workspace metrics" className={styles.kpiRow}>
        <Card>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Credits Available</span>
            <Badge variant="primary">{data.plan.name}</Badge>
          </div>
          <p className={styles.kpiValue}>{data.credits.availableBalance}</p>
          <p className={styles.kpiMeta}>
            {data.usage.creditsUsed} used of {data.plan.monthlyCredits} monthly
            credits
          </p>
        </Card>

        <Card>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>Ready Clips</span>
            <Badge variant="neutral">9:16</Badge>
          </div>
          <p className={styles.kpiValue}>{data.totals.readyClips}</p>
          <p className={styles.kpiMeta}>
            {data.usage.clipExportsUsed} / {data.plan.maxClipExports} exports
            downloaded
          </p>
        </Card>

        <Card>
          <div className={styles.kpiHeader}>
            <span className={styles.kpiLabel}>.docx Deliverables</span>
            <Badge variant="neutral">Docs</Badge>
          </div>
          <p className={styles.kpiValue}>{data.totals.totalDocuments}</p>
          <p className={styles.kpiMeta}>
            Across {data.totals.totalProjects} workspace projects
          </p>
        </Card>
      </section>

      <div className={styles.mainRow}>
        <Card>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Usage Overview</h2>
              <p className={styles.cardSubtitle}>
                Processing activity across transcripts, clips, and documents
              </p>
            </div>
          </div>

          <div className={styles.emptyChart}>
            <strong>No activity recorded yet</strong>
            <span>
              Create a project and run transcription or clip rendering to see
              period activity here.
            </span>
          </div>
        </Card>

        <Card>
          <div className={styles.cardHeader}>
            <div>
              <h2 className={styles.cardTitle}>Quota Breakdown</h2>
              <p className={styles.cardSubtitle}>Current period utilization</p>
            </div>
          </div>

          <div className={styles.formatList}>
            <div className={styles.formatItem}>
              <div className={styles.formatMeta}>
                <span>Monthly Credits</span>
                <span>{creditPct}%</span>
              </div>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${creditPct}%` }}
                />
              </div>
            </div>

            <div className={styles.formatItem}>
              <div className={styles.formatMeta}>
                <span>Clip Exports</span>
                <span>{exportPct}%</span>
              </div>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${exportPct}%` }}
                />
              </div>
            </div>

            <div className={styles.formatItem}>
              <div className={styles.formatMeta}>
                <span>Active Projects</span>
                <span>
                  {data.usage.activeProjectCount} /{" "}
                  {data.plan.maxActiveProjects ?? "∞"}
                </span>
              </div>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{
                    width: `${
                      data.plan.maxActiveProjects
                        ? Math.min(
                            100,
                            Math.round(
                              (data.usage.activeProjectCount /
                                data.plan.maxActiveProjects) *
                                100
                            )
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>Source Moment Summary</h2>
            <p className={styles.cardSubtitle}>
              Scored clip candidates appear here after your first analysis run.
            </p>
          </div>
          <Badge variant="neutral">0 candidates</Badge>
        </div>
      </Card>
    </DashboardShell>
  );
}
