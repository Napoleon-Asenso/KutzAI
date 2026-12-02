import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { UploadCloudIcon } from "@/components/ui/Icons";
import type { AssetsPageData } from "@/server/services/workspace-pages-service";
import styles from "./assets-view.module.css";

interface AssetsViewProps {
  data: AssetsPageData;
}

function formatBytes(bytesStr: string): string {
  const bytes = Number(bytesStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function AssetsView({ data }: AssetsViewProps) {
  const maxUploadLabel = formatBytes(data.plan.maxUploadBytes);

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Assets</h1>
          <p className={styles.subtitle}>
            Private object storage for uploaded media, rendered 9:16 clips,
            thumbnails, and <code>.docx</code> deliverables. Raw source media is
            purged within 24 hours; derived assets follow your{" "}
            {data.plan.retentionDays}-day retention window.
          </p>
        </div>

        <div className={styles.quotaBox}>
          <span className={styles.quotaLabel}>PLAN UPLOAD LIMIT</span>
          <span className={styles.quotaValue}>
            Up to {maxUploadLabel} / file ·{" "}
            {data.plan.maxSourceMinutesPerProject} min max
          </span>
          <Button type="button" variant="primary" size="md" disabled>
            Presigned Upload (Phase 2)
          </Button>
        </div>
      </div>

      <div className={styles.uploadRow}>
        <div className={styles.dropzone}>
          <div className={styles.dropIcon}>
            <UploadCloudIcon />
          </div>
          <h2 className={styles.dropTitle}>Drag & Drop Files Here</h2>
          <p className={styles.dropDesc}>
            Supports MP4, MOV, WebM video; MP3, WAV, M4A, AAC audio; and
            text-layer PDF, DOCX, TXT, MD documents up to {maxUploadLabel} per
            file on {data.plan.name}.
          </p>
          <Badge variant="success">Private S3 presigned ingest</Badge>
        </div>

        <Card>
          <h2 className={styles.filtersTitle}>Filters & View</h2>
          <span className={styles.filterLabel}>ASSET TYPE</span>
          <div className={styles.chips}>
            <Badge variant="primary">All</Badge>
            <Badge variant="neutral">Video</Badge>
            <Badge variant="neutral">Audio</Badge>
            <Badge variant="neutral">Documents</Badge>
          </div>
          <span className={styles.filterLabel}>RETENTION</span>
          <p className={styles.dropDesc}>
            Derived media expires after {data.plan.retentionDays} days on{" "}
            {data.plan.name}. Transcripts and cut lists remain available.
          </p>
        </Card>
      </div>

      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>All Assets</h2>
        <Badge variant="neutral">{data.assets.length} files</Badge>
      </div>

      {data.assets.length === 0 ? (
        <Card variant="subtle">
          <p className={styles.dropDesc}>
            No media assets in this workspace yet. Uploaded sources, rendered
            clips, and <code>.docx</code> exports will appear here.
          </p>
        </Card>
      ) : (
        <div className={styles.assetGrid}>
          {data.assets.map((asset) => (
            <Card key={asset.id}>
              <Badge variant="neutral">{asset.kind}</Badge>
              <p className={styles.quotaValue}>{asset.mimeType}</p>
              <p className={styles.dropDesc}>
                Status: {asset.status}
                {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ""}
              </p>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
