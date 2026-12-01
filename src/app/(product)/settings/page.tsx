import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getSettingsPageData } from "@/server/services/workspace-pages-service";
import styles from "./page.module.css";

export const metadata = buildSeoMetadata({
  title: "Workspace Settings",
  description: "Manage your fluxAi workspace, team, and billing settings.",
  path: "/settings",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/onboarding");
  }

  const data = await getSettingsPageData();
  const creditPct =
    data.plan.monthlyCredits > 0
      ? Math.min(
          100,
          Math.round(
            (data.credits.availableBalance / data.plan.monthlyCredits) * 100
          )
        )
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
          <h1 className={styles.title}>Workspace Settings</h1>
          <p className={styles.subtitle}>
            Manage your profile, workspace members, clip defaults, and
            Flutterwave plan.
          </p>
        </div>
        <Badge variant="primary">{data.workspace.role}</Badge>
      </div>

      <div className={styles.grid}>
        <nav aria-label="Settings sections" className={styles.subnav}>
          <a href="#profile" className={styles.subnavLink}>
            Profile Settings
          </a>
          <a href="#team" className={styles.subnavLink}>
            Team Management
          </a>
          <a href="#preferences" className={styles.subnavLink}>
            AI Preferences
          </a>
          <a href="#billing" className={styles.subnavLink}>
            Billing & Plan
          </a>
        </nav>

        <div className={styles.sections}>
          <section id="profile">
            <Card>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Profile Settings</h2>
              </div>
              <div className={styles.fieldRow}>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Full Name</span>
                  <span className={styles.fieldValue}>
                    {data.user.name ?? "Not set"}
                  </span>
                </div>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Email Address</span>
                  <span className={styles.fieldValue}>{data.user.email}</span>
                </div>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Workspace Name</span>
                  <span className={styles.fieldValue}>
                    {data.workspace.name}
                  </span>
                </div>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Your Role</span>
                  <span className={styles.fieldValue}>
                    {data.workspace.role}
                  </span>
                </div>
              </div>
            </Card>
          </section>

          <section id="team">
            <Card>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Team Management</h2>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={data.plan.tier !== "AGENCY"}
                >
                  Invite Member
                </Button>
              </div>

              <div className={styles.memberList}>
                {data.members.map((member) => (
                  <div key={member.id} className={styles.memberRow}>
                    <div className={styles.memberMeta}>
                      <span className={styles.fieldValue}>
                        {member.user.name ?? member.user.email}
                      </span>
                      <span className={styles.fieldLabel}>
                        {member.user.email}
                      </span>
                    </div>
                    <Badge variant="neutral">{member.role}</Badge>
                  </div>
                ))}
              </div>

              <p className={styles.muted}>
                {data.plan.tier === "AGENCY"
                  ? `Agency includes up to ${data.plan.maxSeats} seats (${data.members.length} used).`
                  : `Multi-user team seats require the Agency plan ($10/mo, up to 3 seats). Current plan: ${data.plan.name} (${data.plan.maxSeats} seat).`}
              </p>
            </Card>
          </section>

          <section id="preferences">
            <Card>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>AI Preferences</h2>
              </div>
              <div className={styles.fieldRow}>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Render Aspect Ratio</span>
                  <span className={styles.fieldValue}>
                    9:16 Vertical ({data.plan.maxResolution})
                  </span>
                </div>
                <div className={styles.fieldBox}>
                  <span className={styles.fieldLabel}>Export Watermark</span>
                  <span className={styles.fieldValue}>
                    {data.plan.watermark ? "Enabled (Free plan)" : "Removed"}
                  </span>
                </div>
              </div>
            </Card>
          </section>

          <section id="billing">
            <Card>
              <div className={styles.cardHeader}>
                <div>
                  <h2 className={styles.cardTitle}>Billing & Plan</h2>
                  <p className={styles.muted}>
                    USD monthly billing via Flutterwave hosted checkout.
                  </p>
                </div>
                <Badge variant="primary">{data.plan.name} Plan</Badge>
              </div>

              <p className={styles.priceValue}>
                ${(data.plan.priceCents / 100).toFixed(2)} / mo
              </p>

              <p className={styles.muted}>
                Credits available: {data.credits.availableBalance} /{" "}
                {data.plan.monthlyCredits} monthly credits (
                {data.credits.reserved} reserved)
              </p>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${creditPct}%` }}
                />
              </div>
            </Card>
          </section>
        </div>
      </div>
    </DashboardShell>
  );
}
