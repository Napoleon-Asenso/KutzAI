"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { UploadCloudIcon } from "@/components/ui/Icons";
import { Button } from "@/components/ui/Button";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";

async function fetchWithCsrf(
  csrfToken: string,
  input: RequestInfo | URL,
  init: RequestInit
) {
  const headers: Record<string, string> = {
    [CSRF_HEADER_NAME]: csrfToken,
  };
  if (init.headers) {
    Object.assign(headers, init.headers as Record<string, string>);
  }
  return fetch(input, { ...init, headers });
}

export interface UploadedAsset {
  id: string;
  kind: string;
  status: string;
  mimeType: string;
  sizeBytes: string | null;
  sourceUrl: string;
  sourcePlatform: string;
  createdAt: string;
}

interface AssetDropzoneProps {
  maxUploadBytes: number;
  planName: string;
  csrfToken: string;
  onAssetUploaded?: (asset: UploadedAsset) => void;
}

const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac"]);

const EXTENSION_TO_MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

function getFileExtension(name: string): string | null {
  const parts = name.split(".");
  if (parts.length < 2) return null;
  return parts.pop()?.toLowerCase() ?? null;
}

export function AssetDropzone({
  maxUploadBytes,
  planName,
  csrfToken,
  onAssetUploaded,
}: AssetDropzoneProps) {
  const router = useRouter();
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>(
    {}
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const maxUploadLabel = formatBytes(maxUploadBytes);

  function handleFileSelect(files: FileList | null) {
    if (!files) return;
    const file = files.item(0);
    if (file) {
      processFile(file);
    }
  }

  function handleClick() {
    fileInputRef.current?.click();
  }

  function handleDragOver(event: React.DragEvent) {
    event.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave(event: React.DragEvent) {
    event.preventDefault();
    setIsDragOver(false);
  }

  async function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setIsDragOver(false);
    const files = event.dataTransfer.files;
    const file = files.item(0);
    if (file) {
      processFile(file);
    }
  }

  function validateFile(
    file: File
  ): { ok: true; mimeType: string } | { ok: false; message: string } {
    const ext = getFileExtension(file.name);
    if (!ext) {
      return {
        ok: false,
        message: `Unsupported file "${file.name}". Allowed: MP4, MOV, WebM video (≤200 MB). For audio or larger videos, use the dedicated upload forms above.`,
      };
    }

    if (AUDIO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Audio files (".${ext}") are not accepted here. Use the "Upload audio to R2" form above.`,
      };
    }

    if (!VIDEO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Unsupported file type ".${ext}". Allowed: MP4, MOV, WebM video (≤200 MB).`,
      };
    }

    if (file.size > MAX_DIRECT_UPLOAD_BYTES) {
      return {
        ok: false,
        message: `Video "${file.name}" is larger than 200 MB. Use the "Upload large video via tus" form above for resumable uploads.`,
      };
    }

    if (file.size > maxUploadBytes) {
      return {
        ok: false,
        message: `File exceeds the ${planName} plan upload limit of ${maxUploadLabel} per file.`,
      };
    }

    const mimeType = EXTENSION_TO_MIME[ext] ?? file.type;
    return { ok: true, mimeType };
  }

  async function processFile(file: File) {
    const validation = validateFile(file);
    if (!validation.ok) {
      setUploadError(validation.message);
      setTimeout(() => setUploadError(null), 5000);
      return;
    }

    const mimeType = validation.mimeType;

    setUploadError(null);
    setIsUploading(true);
    const fileId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setUploadProgress((prev) => ({ ...prev, [fileId]: 0 }));

    try {
      await uploadFileToCloudflareStream(file, fileId, mimeType);
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Upload failed."
      );
      setUploadProgress((prev) => {
        const next = { ...prev };
        delete next[fileId];
        return next;
      });
      setIsUploading(false);
      setTimeout(() => setUploadError(null), 5000);
    }
  }

  async function uploadFileToCloudflareStream(
    file: File,
    fileId: string,
    mimeType: string
  ) {
    // Step 1: Ask our server for a one-time Cloudflare Stream upload URL.
    // Only metadata touches our server; the API token stays server-side.
    setUploadProgress((prev) => ({ ...prev, [fileId]: 10 }));

    const presignResponse = await fetchWithCsrf(
      csrfToken,
      "/api/uploads/presign",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fileName: file.name,
          title: file.name,
          mimeType,
          fileSize: file.size,
        }),
      }
    );

    if (!presignResponse.ok) {
      const errorBody = await presignResponse.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || "Failed to start the upload."
      );
    }

    const presignData = await presignResponse.json();
    const { assetId, uid, uploadURL } = presignData.data;

    // Step 2: Send the file bytes straight to Cloudflare Stream. The file never
    // passes through the Next.js server or the database.
    setUploadProgress((prev) => ({ ...prev, [fileId]: 35 }));

    const formData = new FormData();
    formData.append("file", file);

    const uploadResponse = await fetch(uploadURL, {
      method: "POST",
      body: formData,
    });

    if (!uploadResponse.ok) {
      throw new Error(
        "Upload to Cloudflare Stream failed. Check the file size and try again."
      );
    }

    // Step 3: Ask the server to save the lightweight metadata record.
    setUploadProgress((prev) => ({ ...prev, [fileId]: 85 }));

    const completeResponse = await fetchWithCsrf(
      csrfToken,
      "/api/uploads/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assetId, uid }),
      }
    );

    if (!completeResponse.ok) {
      const errorBody = await completeResponse.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || "Failed to finish the upload."
      );
    }

    const completeData = await completeResponse.json();
    const saved = completeData.data.asset;

    const asset: UploadedAsset = {
      id: saved.id,
      kind: saved.kind,
      status: saved.status,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      sourceUrl: `/api/assets/${saved.id}/download`,
      sourcePlatform: saved.storageProvider,
      createdAt: saved.createdAt,
    };

    setUploadProgress((prev) => ({ ...prev, [fileId]: 100 }));
    setUploadProgress((prev) => {
      const next = { ...prev };
      delete next[fileId];
      return next;
    });
    setIsUploading(false);
    onAssetUploaded?.(asset);
    router.refresh();
  }

  return (
    <div
      className={styles.dropzone}
      data-dragover={isDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={handleClick}
      role="button"
      tabIndex={0}
      aria-label="Drag and drop files or click to upload"
      aria-busy={isUploading}
    >
      <div className={styles.dropIcon}>
        <UploadCloudIcon />
      </div>

      {uploadError ? (
        <p className={styles.dropDesc} style={{ color: "var(--theme-color-error)" }}>
          {uploadError}
        </p>
      ) : isDragOver ? (
        <h2 className={styles.dropTitle}>Drop files here</h2>
      ) : (
        <h2 className={styles.dropTitle}>Drag & Drop Files Here</h2>
      )}

      <p className={styles.dropDesc}>
        Click or drag video files to upload. Files go directly and privately to
        Cloudflare Stream. Supports MP4, MOV, WebM video up to 200 MB per file
        on {planName}. For audio or larger videos, use the dedicated upload
        forms above.
      </p>

      {isUploading && (
        <div className={styles.uploadingBar}>
          {Object.entries(uploadProgress).map(([uploadId, p]) => (
            <div
              key={uploadId}
              className={styles.uploadingFill}
              style={{ width: `${p}%` }}
            />
          ))}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".mp4,.mov,.webm"
        onChange={(e) => handleFileSelect(e.target.files)}
        aria-hidden="true"
        style={{ display: "none" }}
      />

      <Button type="button" variant="primary" size="md" onClick={handleClick} disabled={isUploading}>
        {isUploading ? "Uploading…" : "Select files"}
      </Button>
    </div>
  );
}
