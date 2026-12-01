import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { FileTextIcon, FolderOpenIcon, PlusIcon } from "@/components/ui/Icons";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getDashboardShellData } from "@/server/services/dashboard-service";
import styles from "./page.module.css";

export const metadata = buildSeoMetadata({
  title: "Projects",
  description: "View and manage your fluxAi projects.",
  path: "/dashboard",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/onboarding");
  }

  const data = await getDashboardShellData();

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
          <h1 className={styles.title}>Projects</h1>
          <p className={styles.subtitle}>
            {data.usage.activeProjectCount} of{" "}
            {data.plan.maxActiveProjects ?? "Unlimited"} active projects used on{" "}
            {data.plan.name}
          </p>
        </div>
        <Badge variant="neutral">
          {data.usage.clipExportsUsed} / {data.plan.maxClipExports} clip
          exports used
        </Badge>
      </div>

      {data.projects.length === 0 ? (
        <Card className={styles.emptyCard}>
          <Badge variant="primary">Workspace ready</Badge>
          <h2 className={styles.emptyTitle}>No projects yet</h2>
          <p className={styles.emptyText}>
            Your {data.plan.name} workspace has{" "}
            {data.credits.availableBalance} credits available. This shell is
            ready for URL ingestion, media clipping, and{" "}
            <code>.docx</code> extraction workflows.
          </p>

          <div className={styles.capabilities}>
            <div className={styles.capItem}>
              <div className={styles.capHeading}>
                <PlusIcon />
                <span>URL & Media Ingestion</span>
              </div>
              <p className={styles.capDesc}>
                Direct MP4, MOV, WebM video; MP3, WAV, M4A, AAC audio; or
                permitted source URLs.
              </p>
            </div>

            <div className={styles.capItem}>
              <div className={styles.capHeading}>
                <FolderOpenIcon />
                <span>9:16 Clip Rendering</span>
              </div>
              <p className={styles.capDesc}>
                Word-timestamped transcripts, editable cut lists, prompt
                refinement, and captioned 10–29s clips.
              </p>
            </div>

            <div className={styles.capItem}>
              <div className={styles.capHeading}>
                <FileTextIcon />
                <span>.docx Deliverables</span>
              </div>
              <p className={styles.capDesc}>
                Summaries, show notes, blog drafts, meeting notes, and custom
                documents exported as <code>.docx</code>.
              </p>
            </div>
          </div>
        </Card>
      ) : null}
    </DashboardShell>
  );
}
