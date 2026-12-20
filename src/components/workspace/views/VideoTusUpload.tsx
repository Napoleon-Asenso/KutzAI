"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";
const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

interface VideoTusUploadProps {
  csrfToken: string;
  maxUploadBytes: number;
  planName: string;
}

function getFileExtension(name: string): string | null {
  const parts = name.split(".");
  if (parts.length < 2) return null;
  return parts.pop()?.toLowerCase() ?? null;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(0)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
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

export function VideoTusUpload({
  csrfToken,
  maxUploadBytes,
  planName,
}: VideoTusUploadProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const maxUploadLabel = formatBytes(maxUploadBytes);

  function handleClick() {
    fileInputRef.current?.click();
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files) return;
    const file = files.item(0);
    if (file) {
      processFile(file);
    }
  }

  function validateFile(
    file: File
  ): { ok: true; mimeType: string } | { ok: false; message: string } {
    const ext = getFileExtension(file.name);
    if (!ext || !VIDEO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Unsupported video file "${file.name}". Allowed: MP4, MOV, WebM.`,
      };
    }

    if (file.size <= MAX_DIRECT_UPLOAD_BYTES) {
      return {
        ok: false,
        message: `This upload is for large videos (>200 MB). "${file.name}" is smaller; use the standard drag-and-drop upload instead.`,
      };
    }

    if (file.size > maxUploadBytes) {
      return {
        ok: false,
        message: `File exceeds the ${planName} plan upload limit of ${maxUploadLabel} per file.`,
      };
    }

    return { ok: true, mimeType: VIDEO_MIME_BY_EXTENSION[ext] ?? file.type };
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
    setStatusMessage(null);
    setIsUploading(true);
    setUploadProgress(0);

    try {
      // Step 1: Request a tus upload URL from Cloudflare Stream.
      setStatusMessage("Preparing large video upload…");
      setUploadProgress(5);

      const presignResponse = await fetchWithCsrf(
        csrfToken,
        "/api/uploads/video/presign",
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
          errorBody.error?.message || "Failed to start the video upload."
        );
      }

      const presignData = await presignResponse.json();
      const { assetId, uid, tusUrl } = presignData.data;

      // Step 2: Upload via tus-js-client directly to Cloudflare Stream.
      setStatusMessage("Uploading video chunks to Cloudflare Stream…");
      setUploadProgress(20);

      await uploadWithTus(tusUrl, file, {
        onProgress: (bytesSent, bytesTotal) => {
          const pct = 20 + Math.round((bytesSent / bytesTotal) * 60);
          setUploadProgress(Math.min(pct, 80));
        },
        onSuccess: () => {
          setUploadProgress(85);
          setStatusMessage("Finalizing video upload…");
        },
        onError: (error: Error) => {
          throw error;
        },
      });

      // Step 3: Tell our server the upload finished so it can save metadata.
      const completeResponse = await fetchWithCsrf(
        csrfToken,
        "/api/uploads/video/complete",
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
          errorBody.error?.message || "Failed to finish the video upload."
        );
      }

      setUploadProgress(100);
      setStatusMessage(
        "Large video uploaded to Cloudflare Stream via tus. The asset is ready in All Assets."
      );
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Video upload failed."
      );
    } finally {
      setIsUploading(false);
      setTimeout(() => {
        setUploadProgress(0);
        setUploadError(null);
        setStatusMessage(null);
      }, 5000);
    }
  }

  /**
   * Upload a file to Cloudflare Stream using the tus resumable protocol via
   * tus-js-client. Chunks are sent directly from the browser to Cloudflare;
   * no media bytes pass through fluxAi servers.
   */
  function uploadWithTus(
    tusUrl: string,
    file: File,
    callbacks: {
      onProgress: (bytesSent: number, bytesTotal: number) => void;
      onSuccess: () => void;
      onError: (error: Error) => void;
    }
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      // Dynamically import tus-js-client (browser-only).
      import("tus-js-client").then(({ default: Tus }) => {
        const upload = new Tus.Upload(file, {
          endpoint: tusUrl,
          uploadUrl: tusUrl,
          chunkSize: 5 * 1024 * 1024, // 5 MB chunks, divisible by 256 KiB
          retryDelays: [0, 1000, 3000, 5000],
          onError: (error: Error) => {
            callbacks.onError(error);
            reject(error);
          },
          onProgress: (bytesSent: number, bytesTotal: number) => {
            callbacks.onProgress(bytesSent, bytesTotal);
          },
          onSuccess: () => {
            callbacks.onSuccess();
            resolve();
          },
        });

        upload.start();
      }).catch((error: Error) => {
        callbacks.onError(error);
        reject(error);
      });
    });
  }

  return (
    <Card>
      <div className={styles.linkForm}>
        <h2 className={styles.linkTitle}>Upload large video via tus</h2>
        <p className={styles.dropDesc}>
          Select a video larger than 200 MB (MP4, MOV, WebM). Upload uses
          Cloudflare Stream tus resumable protocol with chunking, pause/resume,
          and automatic retry. No video bytes pass through fluxAi servers.
        </p>

        {uploadError ? (
          <p className={styles.formError} role="alert">
            {uploadError}
          </p>
        ) : null}

        {statusMessage ? (
          <p className={styles.linkStatus} role="status" aria-live="polite">
            {statusMessage}
          </p>
        ) : null}

        <Input
          id="video-tus-upload-file"
          type="file"
          label="Large video file"
          accept=".mp4,.mov,.webm"
          value=""
          onChange={(event) => handleFileSelect(event.target.files)}
          disabled={isUploading}
          required
        />

        <p className={styles.dropDesc}>
          For files over 200 MB up to {maxUploadLabel} per file on {planName}.
          Smaller videos use the standard drag-and-drop upload.
        </p>

        <div className={styles.linkActions}>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={isUploading}
            onClick={handleClick}
          >
            {isUploading ? "Uploading video" : "Select large video file"}
          </Button>
          {isUploading && (
            <div className={styles.uploadingBar}>
              <div
                className={styles.uploadingFill}
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
