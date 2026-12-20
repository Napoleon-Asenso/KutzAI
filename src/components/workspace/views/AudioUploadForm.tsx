"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";

const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac"]);
const AUDIO_MIME_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

interface AudioUploadFormProps {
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

export function AudioUploadForm({
  csrfToken,
  maxUploadBytes,
  planName,
}: AudioUploadFormProps) {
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
    if (!ext || !AUDIO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Unsupported audio file "${file.name}". Allowed: MP3, WAV, M4A, AAC.`,
      };
    }

    if (file.size > maxUploadBytes) {
      return {
        ok: false,
        message: `File exceeds the ${planName} plan upload limit of ${maxUploadLabel} per file.`,
      };
    }

    return { ok: true, mimeType: AUDIO_MIME_BY_EXTENSION[ext] ?? file.type };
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
      // Step 1: Request a presigned PUT URL from our server.
      setStatusMessage("Preparing audio upload…");
      setUploadProgress(5);

      const presignResponse = await fetchWithCsrf(
        csrfToken,
        "/api/uploads/audio/presign",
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
          errorBody.error?.message || "Failed to start the audio upload."
        );
      }

      const presignData = await presignResponse.json();
      const { assetId, r2Key, uploadUrl } = presignData.data;

      // Step 2: PUT the audio file directly to Cloudflare R2. The file never
      // passes through the Next.js server or PostgreSQL.
      setStatusMessage("Uploading audio to Cloudflare R2…");
      setUploadProgress(20);

      await putFileWithProgress(uploadUrl, file, (loaded, total) => {
        const pct = 20 + Math.round((loaded / total) * 60);
        setUploadProgress(Math.min(pct, 80));
      });

      // Step 3: Tell our server the upload finished so it can save the
      // lightweight metadata record and mark the asset READY.
      setStatusMessage("Finalizing audio upload…");
      setUploadProgress(85);

      const completeResponse = await fetchWithCsrf(
        csrfToken,
        "/api/uploads/audio/complete",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ assetId, r2Key }),
        }
      );

      if (!completeResponse.ok) {
        const errorBody = await completeResponse.json().catch(() => ({}));
        throw new Error(
          errorBody.error?.message || "Failed to finish the audio upload."
        );
      }

      setUploadProgress(100);
      setStatusMessage(
        "Audio uploaded to Cloudflare R2. The asset is ready in All Assets."
      );
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Audio upload failed."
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
   * PUT a file to a presigned URL with progress events. XMLHttpRequest is used
   * because the Fetch API does not expose upload progress in all environments.
   */
  function putFileWithProgress(
    url: string,
    file: File,
    onProgress: (loaded: number, total: number) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url, true);
      xhr.setRequestHeader("Content-Type", file.type);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(event.loaded, event.total);
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`R2 upload failed with status ${xhr.status}`));
        }
      };
      xhr.onerror = () => {
        reject(new Error("R2 upload failed. Check your network and try again."));
      };
      xhr.ontimeout = () => {
        reject(new Error("R2 upload timed out. Try again."));
      };
      xhr.send(file);
    });
  }

  return (
    <Card>
      <div className={styles.linkForm}>
        <h2 className={styles.linkTitle}>Upload audio to R2</h2>
        <p className={styles.dropDesc}>
          Select an audio file (MP3, WAV, M4A, AAC). It goes directly and
          privately to Cloudflare R2 via a short-lived presigned PUT URL. Only
          lightweight metadata is saved in PostgreSQL.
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
          id="audio-upload-file"
          type="file"
          label="Audio file"
          accept=".mp3,.wav,.m4a,.aac"
          value=""
          onChange={(event) => handleFileSelect(event.target.files)}
          disabled={isUploading}
          required
        />

        <p className={styles.dropDesc}>
          Up to {maxUploadLabel} per file on {planName}. No audio bytes pass
          through fluxAi servers.
        </p>

        <div className={styles.linkActions}>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={isUploading}
            onClick={handleClick}
          >
            {isUploading ? "Uploading audio" : "Select audio file"}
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
