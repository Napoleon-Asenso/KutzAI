import { Badge } from "@/components/ui/Badge";
import {
  FileTextIcon,
  FolderOpenIcon,
  PlusIcon,
} from "@/components/ui/Icons";
import type { DashboardShellDto } from "@/server/services/dashboard-service";
import styles from "./dashboard-view.module.css";

interface DashboardViewProps {
  data: DashboardShellDto;
}

function getFirstName(name: string | null): string {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) {
    return "there";
  }
  return trimmed.split(/\s+/)[0] ?? "there";
}

export function DashboardView({ data }: DashboardViewProps) {
  const firstName = getFirstName(data.user.name);

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Hi, {firstName}</h1>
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
        <div className={styles.emptyCard}>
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
        </div>
      ) : (
        <section
          className={styles.projectSection}
          aria-labelledby="dashboard-projects-heading"
        >
          <div className={styles.sectionHeader}>
            <h2
              id="dashboard-projects-heading"
              className={styles.sectionTitle}
            >
              Projects
            </h2>
            <Badge variant="neutral">{data.projects.length} shown</Badge>
          </div>
          <ul className={styles.projectList}>
            {data.projects.map((project) => (
              <li
                key={project.id}
                id={`project-${project.id}`}
                className={styles.projectCard}
              >
                <div className={styles.projectHead}>
                  <h3 className={styles.projectTitle}>{project.title}</h3>
                  <Badge variant="neutral">{project.sourceType}</Badge>
                </div>
                <p className={styles.projectMeta}>
                  {project.status} · Added{" "}
                  {new Date(project.createdAt).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
