import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { getEditorPageData } from "@/server/services/workspace-pages-service";
import styles from "./page.module.css";

export const metadata = buildSeoMetadata({
  title: "AI Clip Editor",
  description: "Refine 9:16 clips with structured natural-language prompts.",
  path: "/editor",
  indexable: false,
});

export const dynamic = "force-dynamic";

const EDIT_CATEGORIES = [
  "Timing",
  "Hook & Copy",
  "Captions",
  "Framing",
  "Pacing",
  "Branding",
];

export default async function EditorPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }
  if (!session.onboardingCompletedAt) {
    redirect("/onboarding");
  }

  const data = await getEditorPageData();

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
          <h1 className={styles.title}>AI Clip Editor</h1>
          <p className={styles.subtitle}>
            Refine 10–29 second vertical clips with structured natural-language
            prompts and versioned previews.
          </p>
        </div>

        <div className={styles.headerActions}>
          <Badge variant="neutral">
            {data.plan.maxResolution}
            {data.plan.watermark ? " · Watermarked" : ""}
          </Badge>
          <Button type="button" variant="primary" size="md" disabled>
            Render Final (6 credits)
          </Button>
        </div>
      </div>

      <div className={styles.studio}>
        <Card>
          <h2 className={styles.panelTitle}>Project Clips</h2>
          {data.clips.length === 0 ? (
            <p className={styles.muted}>
              No clip candidates or drafts yet. Ingest a video or audio source
              to generate 5–20 scored clip candidates.
            </p>
          ) : (
            <div className={styles.clipList}>
              {data.clips.map((clip) => (
                <div key={clip.id} className={styles.clipRow}>
                  <strong>{clip.title}</strong>
                  <span className={styles.muted}>
                    {Math.round(clip.durationMs / 1000)}s · {clip.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className={styles.stageCard}>
          <div className={styles.previewFrame}>
            <Badge variant="primary">9:16 Preview Stage</Badge>
            <strong>1080 × 1920 Vertical Frame</strong>
            <p className={styles.muted}>
              First draft preview per clip is free (540p). Select a clip to
              preview burned-in captions and face-tracked reframing.
            </p>
          </div>

          <div className={styles.timelineStrip}>
            <span className={styles.muted}>00:00 / 00:29 max</span>
            <Badge variant="neutral">Word-snapped boundaries</Badge>
          </div>
        </Card>

        <Card>
          <div className={styles.inspectorStack}>
            <div>
              <h2 className={styles.panelTitle}>Prompt Refinement</h2>
              <p className={styles.muted}>
                Supported edits (max 500 chars). Re-render after a prompt edit
                costs 2 credits.
              </p>
            </div>

            <div className={styles.categoryGrid}>
              {EDIT_CATEGORIES.map((cat) => (
                <Badge key={cat} variant="neutral">
                  {cat}
                </Badge>
              ))}
            </div>

            <div>
              <label htmlFor="editor-prompt" className={styles.muted}>
                Refinement prompt
              </label>
              <textarea
                id="editor-prompt"
                maxLength={500}
                disabled
                placeholder='e.g. "Start two seconds earlier and make the hook punchier"'
                className={styles.promptBox}
              />
            </div>

            <Button type="button" variant="secondary" size="md" fullWidth disabled>
              Apply Edit Plan (2 credits)
            </Button>
          </div>
        </Card>
      </div>
    </DashboardShell>
  );
}
