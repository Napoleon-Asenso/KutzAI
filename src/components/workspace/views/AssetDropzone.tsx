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

  function validateFile(file: File): { ok: true; mimeType: string } | { ok: false; message: string } {
    const ext = getFileExtension(file.name);
    if (!ext) {
      return {
        ok: false,
        message: `Unsupported file “${file.name}”. Allowed: MP4, MOV, WebM video; MP3, WAV, M4A, AAC audio.`,
      };
    }

    if (!VIDEO_EXTENSIONS.has(ext) && !AUDIO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Unsupported file type ".${ext}". Allowed: MP4, MOV, WebM video; MP3, WAV, M4A, AAC audio.`,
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

    const isVideo = VIDEO_EXTENSIONS.has(getFileExtension(file.name) ?? "");
    const mimeType = validation.mimeType;

    setUploadError(null);
    setIsUploading(true);
    const fileId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setUploadProgress((prev) => ({ ...prev, [fileId]: 0 }));

    try {
      if (isVideo) {
        await uploadVideoToYouTube(file, fileId, mimeType);
      } else {
        await uploadAudioToStorage(file, fileId, mimeType);
      }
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

  async function uploadVideoToYouTube(
    file: File,
    fileId: string,
    mimeType: string
  ) {
    // Step 1: Initiate YouTube resumable upload → get session URL
    setUploadProgress((prev) => ({ ...prev, [fileId]: 10 }));

    const initiateResponse = await fetchWithCsrf(
      csrfToken,
      "/api/uploads/youtube/initiate",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fileName: file.name,
          mimeType,
          fileSize: file.size,
        }),
      }
    );

    if (!initiateResponse.ok) {
      const errorBody = await initiateResponse.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || "Failed to start YouTube upload."
      );
    }

    const initiateData = await initiateResponse.json();
    const { uploadUrl } = initiateData.data;

    // Step 2: Upload video bytes directly to YouTube
    setUploadProgress((prev) => ({ ...prev, [fileId]: 50 }));

    const uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers: {
        "Content-Type": mimeType,
      },
    });

    if (!uploadResponse.ok) {
      throw new Error("Upload to YouTube failed.");
    }

    const uploadBody = await uploadResponse.json();
    const videoId = uploadBody.id;

    if (!videoId) {
      throw new Error("YouTube did not return a video ID.");
    }

    setUploadProgress((prev) => ({ ...prev, [fileId]: 90 }));

    // Step 3: Register the YouTube video ID (creates project reference, no MediaAsset row)
    const registerResponse = await fetchWithCsrf(
      csrfToken,
      "/api/uploads/youtube/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          videoId,
          fileName: file.name,
          mimeType,
          fileSize: file.size,
        }),
      }
    );

    if (!registerResponse.ok) {
      const errorBody = await registerResponse.json().catch(() => ({}));
      throw new Error(
        errorBody.error?.message || "Failed to register YouTube upload."
      );
    }

    const registerData = await registerResponse.json();
    const saved = registerData.data.asset;
    const asset: UploadedAsset = {
      id: saved.id,
      kind: saved.kind,
      status: saved.status,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      sourceUrl: registerData.data.sourceUrl,
      sourcePlatform: "youtube",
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

  async function uploadAudioToStorage(
    file: File,
    fileId: string,
    mimeType: string
  ) {
    // Step 1: Ask the server for a presigned PUT and a pending asset row.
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
    const { assetId, uploadUrl, headers } = presignData.data;

    // Step 2: Send the bytes straight to object storage. The file never passes
    // through the Next.js server.
    setUploadProgress((prev) => ({ ...prev, [fileId]: 35 }));

    const putResponse = await fetch(uploadUrl, {
      method: "PUT",
      body: file,
      headers,
    });

    if (!putResponse.ok) {
      throw new Error("Upload to storage failed. Check the bucket CORS policy.");
    }

    // Step 3: Ask the server to verify the object and mark it ready.
    setUploadProgress((prev) => ({ ...prev, [fileId]: 85 }));

    const completeResponse = await fetchWithCsrf(
      csrfToken,
      "/api/uploads/complete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assetId }),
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
        Click or drag files to upload. Videos go privately to the fluxAi
        YouTube channel, audio goes to private object storage. Supports MP4,
        MOV, WebM video; MP3, WAV, M4A, AAC audio up to {maxUploadLabel} per
        file on {planName}.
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
        accept=".mp4,.mov,.webm,.mp3,.wav,.m4a,.aac"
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
