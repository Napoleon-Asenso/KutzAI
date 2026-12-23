import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { deleteAssetAction } from "@/server/actions/delete-asset";
import type { AssetsPageData } from "@/server/services/workspace-pages-service";
import { UnifiedUploadCard } from "./UnifiedUploadCard";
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
          <UnifiedUploadCard
            maxUploadBytes={maxUploadBytes}
            csrfToken={csrfToken}
          />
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
        <form action={deleteAssetAction} className={styles.assetForm}>
          {data.assets.map((asset) => {
            const isRemovable =
              asset.status === "FAILED" || asset.status === "PENDING";

            return (
              <Card key={asset.id} className={styles.assetCard}>
                <div className={styles.assetBody}>
                  {asset.status === "PENDING" ? (
                    <span className={styles.statusText}>
                      Status: {asset.status} {asset.storageProvider}
                    </span>
                  ) : asset.status === "FAILED" ? (
                    <span className={styles.statusText} style={{ color: "#dc2626" }}>
                      Status: {asset.status} {asset.storageProvider}
                    </span>
                  ) : (
                    <>
                      <span className={styles.statusText}>
                        Status: {asset.status} {asset.storageProvider}
                      </span>
                      <a
                        className={styles.dropDesc}
                        href={`/api/assets/${asset.id}/download`}
                      >
                        Download
                      </a>
                    </>
                  )}
                </div>

                <div className={styles.assetRight}>
                  <div className={styles.assetInfo}>
                    <Badge variant="neutral">{asset.kind}</Badge>
                    <p className={styles.quotaValue}>{asset.mimeType}</p>
                    {asset.sizeBytes ? (
                      <p className={styles.dropDesc}>
                        {formatBytes(asset.sizeBytes)}
                      </p>
                    ) : null}
                  </div>

                  {isRemovable ? (
                    <div className={styles.removeWrapper}>
                      <input type="hidden" name="assetId" value={asset.id} />
                      <Button
                        type="submit"
                        variant="secondary"
                        size="sm"
                      >
                        Remove
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </form>
      )}
    </>
  );
}
