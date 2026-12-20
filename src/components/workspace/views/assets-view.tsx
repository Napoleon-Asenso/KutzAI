import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { AssetsPageData } from "@/server/services/workspace-pages-service";
import { AssetDropzone } from "./AssetDropzone";
import { AudioUploadForm } from "./AudioUploadForm";
import { LinkUploadForm } from "./LinkUploadForm";
import { PendingAssetStatus } from "./PendingAssetStatus";
import { VideoTusUpload } from "./VideoTusUpload";
import styles from "./assets-view.module.css";

interface AssetsViewProps {
  data: AssetsPageData;
  csrfToken: string;
}

function formatBytes(bytesStr: string): string {
  const bytes = Number(bytesStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function AssetsView({ data, csrfToken }: AssetsViewProps) {
  const maxUploadLabel = formatBytes(data.plan.maxUploadBytes);
  const maxUploadBytes = Number(data.plan.maxUploadBytes);

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Assets</h1>
          <p className={styles.subtitle}>
            Audio uploads go directly to private Cloudflare R2 storage. Video
            uploads go directly to private Cloudflare Stream storage. Signed
            links handle downloads. Rendered 9:16 clips, thumbnails, and{" "}
            <code>.docx</code> deliverables follow your{" "}
            {data.plan.retentionDays}-day retention window.
          </p>
        </div>

        <div className={styles.quotaBox}>
          <span className={styles.quotaLabel}>PLAN UPLOAD LIMIT</span>
          <span className={styles.quotaValue}>
            Up to {maxUploadLabel} / file{" "}
            {data.plan.maxSourceMinutesPerProject} min max
          </span>
        </div>
      </div>

      <div className={styles.uploadRow}>
        <div className={styles.uploadColumn}>
          <AssetDropzone
            maxUploadBytes={maxUploadBytes}
            planName={data.plan.name}
            csrfToken={csrfToken}
          />
          <AudioUploadForm
            maxUploadBytes={maxUploadBytes}
            planName={data.plan.name}
            csrfToken={csrfToken}
          />
          <VideoTusUpload
            maxUploadBytes={maxUploadBytes}
            planName={data.plan.name}
            csrfToken={csrfToken}
          />
          <LinkUploadForm csrfToken={csrfToken} />
        </div>

        <Card>
          <h2 className={styles.filtersTitle}>Filters & View</h2>
          <span className={styles.filterLabel}>ASSET TYPE</span>
          <div className={styles.chips}>
            <Badge variant="primary">All</Badge>
            <Badge variant="neutral">Video</Badge>
            <Badge variant="neutral">Audio</Badge>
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
                Status: {asset.status}{" "}
                {asset.storageProvider}
                {asset.sizeBytes ? ` ${formatBytes(asset.sizeBytes)}` : ""}
              </p>
              {asset.status === "READY" ? (
                <a
                  className={styles.dropDesc}
                  href={`/api/assets/${asset.id}/download`}
                >
                  Download
                </a>
              ) : null}
              {asset.status === "PENDING" ? (
                <PendingAssetStatus
                  assetId={asset.id}
                  csrfToken={csrfToken}
                />
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
