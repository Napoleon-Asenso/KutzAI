"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button, getButtonClassName } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  DownloadIcon,
  EditIcon,
  FilmIcon,
  MusicIcon,
  RetryIcon,
  TrashIcon,
} from "@/components/ui/Icons";
import { deleteAssetAction } from "@/server/actions/delete-asset";
import type { AssetsPageData } from "@/server/services/workspace-pages-service";
import styles from "./assets-view.module.css";

type Asset = NonNullable<AssetsPageData["assets"]>[number];

const CSRF_HEADER_NAME = "x-fluxai-csrf";
const ABSOLUTE_UPLOAD_CAP_BYTES = 2 * 1024 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac"]);
const MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

const KIND_LABELS: Record<string, string> = {
  SOURCE_VIDEO: "Video",
  SOURCE_AUDIO: "Audio",
  SOURCE_DOCUMENT: "Document",
  WORKING_SOURCE: "Working source",
  CLIP_RENDER: "Clip render",
  CLIP_THUMBNAIL: "Thumbnail",
  TRANSCRIPT_JSON: "Transcript",
  DOCX: "DOCX",
  EXPORT_ARCHIVE: "Export archive",
  BRAND_LOGO: "Brand logo",
};

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind;
}

function statusVariant(
  status: string
): "success" | "warning" | "error" | "neutral" {
  switch (status) {
    case "READY":
      return "success";
    case "PENDING":
    case "UPLOADING":
      return "warning";
    case "FAILED":
      return "error";
    default:
      return "neutral";
  }
}

function formatBytes(bytesStr: string): string {
  const bytes = Number(bytesStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${kb.toFixed(0)} KB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

async function fetchWithCsrf(
  csrfToken: string,
  input: RequestInfo | URL,
  init: RequestInit
): Promise<Response> {
  const headers: Record<string, string> = {
    [CSRF_HEADER_NAME]: csrfToken,
  };
  if (init.headers) {
    Object.assign(headers, init.headers as Record<string, string>);
  }
  return fetch(input, { ...init, headers });
}

export function AssetCard({
  asset,
  csrfToken,
}: {
  asset: Asset;
  csrfToken: string;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isRemoved, setIsRemoved] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Move keyboard focus somewhere sensible once the card disappears.
  useEffect(() => {
    if (isRemoved) {
      document.getElementById("all-assets-heading")?.focus();
    }
  }, [isRemoved]);

  const isAudio =
    asset.kind === "SOURCE_AUDIO" || asset.mimeType.startsWith("audio/");
  const label = kindLabel(asset.kind);
  const isReady = asset.status === "READY";
  // Device uploads create the project with no sourceUrl; link uploads set it.
  const isDeviceUpload = isReady && asset.project?.sourceUrl === null;

  async function handleDelete() {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);
    setError(null);
    // Optimistic: remove the card from the UI right away.
    setIsRemoved(true);

    try {
      const formData = new FormData();
      formData.set("assetId", asset.id);
      const result = await deleteAssetAction(formData);

      if (result?.success) {
        router.refresh();
        return;
      }

      setIsRemoved(false);
      setIsDeleting(false);
      setError(result?.error ?? "Could not delete the upload.");
    } catch {
      setIsRemoved(false);
      setIsDeleting(false);
      setError("Could not delete the upload. Try again in a moment.");
    }
  }

  function handleRetryClick() {
    if (isRetrying) {
      return;
    }
    setError(null);
    fileInputRef.current?.click();
  }

  async function handleRetryFile(files: FileList | null) {
    const file = files?.item(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (!file) {
      return;
    }

    const ext = file.name.includes(".")
      ? file.name.split(".").pop()?.toLowerCase() ?? ""
      : "";
    const allowed = isAudio ? AUDIO_EXTENSIONS : VIDEO_EXTENSIONS;

    if (!ext || !allowed.has(ext)) {
      setError(
        isAudio
          ? "Unsupported file type. Use MP3, WAV, M4A, or AAC audio."
          : "Unsupported file type. Use MP4, MOV, or WebM video."
      );
      return;
    }

    const mimeType = MIME_BY_EXTENSION[ext] ?? file.type;

    if (file.size > ABSOLUTE_UPLOAD_CAP_BYTES) {
      setError("That file exceeds the 2 GB upload cap.");
      return;
    }

    setIsRetrying(true);
    setError(null);

    try {
      const retryResponse = await fetchWithCsrf(
        csrfToken,
        `/api/uploads/${asset.id}/retry`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            mimeType,
            fileSize: file.size,
          }),
        }
      );

      if (!retryResponse.ok) {
        const errorBody = await retryResponse.json().catch(() => null);
        throw new Error(
          errorBody?.error?.message || "Could not restart the upload."
        );
      }

      const retryData = await retryResponse.json();
      const { uploadURL, uid } = retryData.data;
      if (!uploadURL || !uid) {
        throw new Error("The retry response was incomplete.");
      }

      const uploadResponse = await fetch(uploadURL, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });

      if (!uploadResponse.ok) {
        throw new Error(
          `Upload to storage failed (HTTP ${uploadResponse.status}). Try again.`
        );
      }

      const completeResponse = await fetchWithCsrf(
        csrfToken,
        "/api/uploads/complete",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assetId: asset.id, uid }),
        }
      );

      if (!completeResponse.ok) {
        const errorBody = await completeResponse.json().catch(() => null);
        throw new Error(
          errorBody?.error?.message || "Failed to finish the upload."
        );
      }

      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setIsRetrying(false);
    }
  }

  if (isRemoved) {
    return null;
  }

  const isPreviewableVideo = isReady && asset.mimeType.startsWith("video/");

  return (
    <Card className={styles.assetCard}>
      <div className={styles.assetPreviewFrame}>
        {isPreviewableVideo ? (
          <video
            className={styles.assetPreview}
            controls
            preload="metadata"
            playsInline
            src={`/api/assets/${asset.id}/stream`}
            aria-label={`Video preview: ${asset.mimeType}`}
          >
            Your browser cannot play this video.{" "}
            <a href={`/api/assets/${asset.id}/download`}>
              Download the file instead
            </a>
            .
          </video>
        ) : (
          <span className={styles.assetPreviewPlaceholder} aria-hidden="true">
            {isAudio ? <MusicIcon /> : <FilmIcon />}
          </span>
        )}
      </div>

      <div className={styles.assetContent}>
        <div className={styles.assetTitleRow}>
          <div className={styles.assetKind}>
            <h3 className={styles.assetKindLabel}>{label}</h3>
            <p className={styles.assetMime}>{asset.mimeType}</p>
          </div>
          <Badge variant={statusVariant(asset.status)}>{asset.status}</Badge>
        </div>

        <dl className={styles.assetMeta}>
          <div className={styles.assetMetaItem}>
            <dt>Size</dt>
            <dd>{asset.sizeBytes ? formatBytes(asset.sizeBytes) : "Pending"}</dd>
          </div>
          <div className={styles.assetMetaItem}>
            <dt>Added</dt>
            <dd>{formatDate(asset.createdAt)}</dd>
          </div>
        </dl>

        {error ? (
          <p className={styles.assetError} role="alert">
            {error}
          </p>
        ) : null}

        <div className={styles.assetActions}>
          {isReady ? (
            <>
              {isDeviceUpload ? (
                <div className={styles.deleteWrapper}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className={styles.deleteButton}
                    onClick={handleDelete}
                    disabled={isDeleting}
                    aria-label={`Remove ${label.toLowerCase()} upload (${asset.mimeType})`}
                  >
                    <TrashIcon />
                    Remove
                  </Button>
                </div>
              ) : (
                <a
                  className={getButtonClassName({
                    variant: "secondary",
                    size: "sm",
                  })}
                  href={`/api/assets/${asset.id}/download`}
                  aria-label={`Download ${asset.mimeType}`}
                >
                  <DownloadIcon />
                  Download
                </a>
              )}
              <Link
                className={getButtonClassName({
                  variant: "secondary",
                  size: "sm",
                })}
                href="/dashboard?view=editor"
                aria-label={`Edit ${label.toLowerCase()} upload (${asset.mimeType})`}
              >
                <EditIcon />
                Edit
              </Link>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRetryClick}
                disabled={isRetrying}
                aria-label={`Retry ${label.toLowerCase()} upload (${asset.mimeType})`}
              >
                <RetryIcon />
                {isRetrying ? "Retrying..." : "Retry"}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept={
                  isAudio ? ".mp3,.wav,.m4a,.aac" : ".mp4,.mov,.webm"
                }
                onChange={(e) => handleRetryFile(e.target.files)}
                aria-hidden="true"
                tabIndex={-1}
                style={{ display: "none" }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className={styles.deleteButton}
                onClick={handleDelete}
                disabled={isDeleting}
                aria-label={`Delete ${label.toLowerCase()} upload (${asset.mimeType})`}
              >
                <TrashIcon />
                Delete
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
