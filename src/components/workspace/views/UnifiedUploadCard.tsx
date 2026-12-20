"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";
const MAX_DIRECT_UPLOAD_BYTES = 200 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "aac"]);
const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};
const AUDIO_MIME_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
};

type UploadMode = "video" | "audio" | "large-video" | "link";

interface UnifiedUploadCardProps {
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

const MODE_CONFIG: Record<
  UploadMode,
  { label: string; buttonText: string; accept: string }
> = {
  video: {
    label: "Video (≤200 MB)",
    buttonText: "Select video file",
    accept: ".mp4,.mov,.webm",
  },
  audio: {
    label: "Audio",
    buttonText: "Select audio file",
    accept: ".mp3,.wav,.m4a,.aac",
  },
  "large-video": {
    label: "Large video (>200 MB)",
    buttonText: "Select large video file",
    accept: ".mp4,.mov,.webm",
  },
  link: {
    label: "Link",
    buttonText: "Upload from link",
    accept: "",
  },
};

/**
 * Single unified upload card containing all four upload methods.
 * A mode selector chooses the upload type. One action button changes
 * its text to reflect the current job (select video, select audio,
 * select large video, or upload link).
 */
export function UnifiedUploadCard({
  csrfToken,
  maxUploadBytes,
  planName,
}: UnifiedUploadCardProps) {
  const [mode, setMode] = useState<UploadMode>("video");
  const maxUploadLabel = formatBytes(maxUploadBytes);

  return (
    <Card>
      <div className={styles.linkForm}>
        <div>
          <h2 className={styles.linkTitle}>Upload media</h2>
          <p className={styles.dropDesc}>
            Upload audio, video, or media links. Audio goes to Cloudflare R2,
            video goes to Cloudflare Stream. No media bytes pass through
            fluxAi servers.
          </p>
        </div>

        <div className={styles.modeSelector}>
          <label className={styles.modeSelectorLabel}>Upload as</label>
          <select
            id="unified-upload-mode"
            value={mode}
            onChange={(event) => setMode(event.target.value as UploadMode)}
            className={styles.modeSelectorSelect}
          >
            {Object.entries(MODE_CONFIG).map(([m, info]) => (
              <option key={m} value={m as UploadMode}>
                {info.label}
              </option>
            ))}
          </select>
        </div>

        {mode === "video" && (
          <DragDropZone
            csrfToken={csrfToken}
            maxUploadBytes={maxUploadBytes}
            planName={planName}
            maxUploadLabel={maxUploadLabel}
            buttonText={MODE_CONFIG.video.buttonText}
            accept={MODE_CONFIG.video.accept}
          />
        )}

        {mode === "audio" && (
          <AudioUploadSection
            csrfToken={csrfToken}
            maxUploadBytes={maxUploadBytes}
            planName={planName}
            maxUploadLabel={maxUploadLabel}
            buttonText={MODE_CONFIG.audio.buttonText}
            accept={MODE_CONFIG.audio.accept}
          />
        )}

        {mode === "large-video" && (
          <LargeVideoSection
            csrfToken={csrfToken}
            maxUploadBytes={maxUploadBytes}
            planName={planName}
            maxUploadLabel={maxUploadLabel}
            buttonText={MODE_CONFIG["large-video"].buttonText}
            accept={MODE_CONFIG["large-video"].accept}
          />
        )}

        {mode === "link" && (
          <LinkUploadSection csrfToken={csrfToken} />
        )}
      </div>
    </Card>
  );
}

/* ── Drag & drop small video ── */

interface DragDropZoneProps {
  csrfToken: string;
  maxUploadBytes: number;
  planName: string;
  maxUploadLabel: string;
  buttonText: string;
  accept: string;
}

function DragDropZone({
  csrfToken,
  maxUploadBytes,
  planName,
  maxUploadLabel,
  buttonText,
  accept,
}: DragDropZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>(
    {}
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  function handleClick() {
    fileInputRef.current?.click();
  }

  function handleFileSelect(files: FileList | null) {
    if (!files) return;
    const file = files.item(0);
    if (file) {
      processFile(file);
    }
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
        message: `Unsupported file "${file.name}". Allowed: MP4, MOV, WebM video (≤200 MB).`,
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
        message: `Video "${file.name}" is larger than 200 MB. Use the "Large video (>200 MB)" mode.`,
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
    setIsUploading(true);
    const fileId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setUploadProgress((prev) => ({ ...prev, [fileId]: 0 }));

    try {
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

      setUploadProgress((prev) => ({ ...prev, [fileId]: 100 }));
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Upload failed."
      );
    } finally {
      setIsUploading(false);
      setTimeout(() => {
        setUploadProgress({});
        setUploadError(null);
      }, 5000);
    }
  }

  return (
    <div>
      <div
        className={styles.dropzone}
        data-dragover={isDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={handleClick}
        role="button"
        tabIndex={0}
        aria-label="Drag and drop video files or click to upload"
        aria-busy={isUploading}
      >
        <div className={styles.dropIcon}>
          <svg
            className="upload-icon"
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
        </div>

        {uploadError ? (
          <p className={styles.dropDesc} style={{ color: "var(--theme-color-error)" }}>
            {uploadError}
          </p>
        ) : isDragOver ? (
          <h2 className={styles.dropTitle}>Drop video here</h2>
        ) : (
          <h2 className={styles.dropTitle}>Drag & drop video</h2>
        )}

        <p className={styles.dropDesc}>
          Click or drag video files to upload. Files go directly and privately to
          Cloudflare Stream. Supports MP4, MOV, WebM video up to 200 MB per file
          on {planName}.
        </p>

        {isUploading && Object.values(uploadProgress).length > 0 && (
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
          accept={accept}
          onChange={(e) => handleFileSelect(e.target.files)}
          aria-hidden="true"
          style={{ display: "none" }}
        />
      </div>

      <div className={styles.linkActions}>
        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={isUploading}
          onClick={handleClick}
        >
          {buttonText}
        </Button>
      </div>
    </div>
  );
}

/* ── Audio upload (R2) ── */

interface AudioUploadSectionProps {
  csrfToken: string;
  maxUploadBytes: number;
  planName: string;
  maxUploadLabel: string;
  buttonText: string;
  accept: string;
}

function AudioUploadSection({
  csrfToken,
  maxUploadBytes,
  planName,
  maxUploadLabel,
  buttonText,
  accept,
}: AudioUploadSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

      setStatusMessage("Uploading audio to Cloudflare R2…");
      setUploadProgress(20);

      await putFileWithProgress(uploadUrl, file, (loaded, total) => {
        const pct = 20 + Math.round((loaded / total) * 60);
        setUploadProgress(Math.min(pct, 80));
      });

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

  function handleClick() {
    fileInputRef.current?.click();
  }

  return (
    <div>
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

      <p className={styles.dropDesc}>
        Select an audio file (MP3, WAV, M4A, AAC). It goes directly and
        privately to Cloudflare R2 via a short-lived presigned PUT URL.
      </p>

      <p className={styles.dropDesc}>
        Up to {maxUploadLabel} per file on {planName}. No audio bytes pass
        through fluxAi servers.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={(e) => handleFileSelect(e.target.files)}
        aria-hidden="true"
        style={{ display: "none" }}
      />

      <div className={styles.linkActions}>
        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={isUploading}
          onClick={handleClick}
        >
          {buttonText}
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
  );
}

/* ── Large video tus ── */

interface LargeVideoSectionProps {
  csrfToken: string;
  maxUploadBytes: number;
  planName: string;
  maxUploadLabel: string;
  buttonText: string;
  accept: string;
}

function LargeVideoSection({
  csrfToken,
  maxUploadBytes,
  planName,
  maxUploadLabel,
  buttonText,
  accept,
}: LargeVideoSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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
        message: `This mode is for large videos (>200 MB). "${file.name}" is smaller; use the "Video (≤200 MB)" mode instead.`,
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
      import("tus-js-client").then(({ default: Tus }) => {
        const upload = new Tus.Upload(file, {
          endpoint: tusUrl,
          uploadUrl: tusUrl,
          chunkSize: 5 * 1024 * 1024,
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

  function handleClick() {
    fileInputRef.current?.click();
  }

  return (
    <div>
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

      <p className={styles.dropDesc}>
        Select a large video file (MP4, MOV, WebM). Upload uses Cloudflare
        Stream tus resumable protocol with chunking, pause/resume, and
        automatic retry.
      </p>

      <p className={styles.dropDesc}>
        For files over 200 MB up to {maxUploadLabel} per file on {planName}.
        Smaller videos use the &quot;Video (≤200 MB)&quot; mode.
      </p>

      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        onChange={(e) => handleFileSelect(e.target.files)}
        aria-hidden="true"
        style={{ display: "none" }}
      />

      <div className={styles.linkActions}>
        <Button
          type="button"
          variant="primary"
          size="md"
          disabled={isUploading}
          onClick={handleClick}
        >
          {buttonText}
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
  );
}

/* ── Link upload ── */

interface LinkUploadSectionProps {
  csrfToken: string;
}

function LinkUploadSection({ csrfToken }: LinkUploadSectionProps) {
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const LINK_FIELD_ERROR_CODES = new Set([
    "INVALID_LINK_URL",
    "UNSAFE_LINK_URL",
    "LINK_HOST_UNRESOLVED",
    "UNSUPPORTED_LINK_PAGE",
    "UNSUPPORTED_LINK_TYPE",
  ]);

  function postJson(path: string, body: unknown): Promise<Response> {
    return fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [CSRF_HEADER_NAME]: csrfToken,
      },
      body: JSON.stringify(body),
    });
  }

  async function readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function asString(value: unknown): string | null {
    return typeof value === "string" ? value : null;
  }

  function readApiError(payload: unknown): {
    code: string | null;
    message: string;
    nextAction: string | null;
    correlationId: string | null;
  } | null {
    if (!isRecord(payload) || !isRecord(payload.error)) {
      return null;
    }
    const message = asString(payload.error.message);
    if (!message) {
      return null;
    }
    return {
      code: asString(payload.error.code),
      message,
      nextAction: asString(payload.error.nextAction),
      correlationId: asString(payload.error.correlationId),
    };
  }

  function formatApiError(error: {
    code: string | null;
    message: string;
    nextAction: string | null;
    correlationId: string | null;
  }): string {
    const parts = [error.message];
    if (error.nextAction) {
      parts.push(error.nextAction);
    }
    if (error.correlationId) {
      parts.push(`(Ref: ${error.correlationId})`);
    }
    return parts.join(" ");
  }

  function validateUrl(value: string): string | undefined {
    const trimmed = value.trim();
    if (!trimmed) {
      return "Enter a media link.";
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return "Enter a full URL, including https://.";
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "Use an http:// or https:// link.";
    }
    return undefined;
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const validationError = validateUrl(url);
    if (validationError) {
      setUrlError(validationError);
      setFormError(null);
      setStatusMessage(null);
      return;
    }

    setUrlError(null);
    setFormError(null);
    setStatusMessage("Sending link to Cloudflare Stream…");
    setIsSubmitting(true);

    try {
      const linkResponse = await postJson("/api/uploads/link", {
        url: url.trim(),
        title: title.trim() || undefined,
      });
      const linkPayload = await readJson(linkResponse);

      if (!linkResponse.ok) {
        const apiError = readApiError(linkPayload);
        if (apiError?.code && LINK_FIELD_ERROR_CODES.has(apiError.code)) {
          setUrlError(formatApiError(apiError));
        } else {
          setFormError(
            apiError
              ? formatApiError(apiError)
              : "Could not start the link upload. Try again in a moment."
          );
        }
        setStatusMessage(null);
        return;
      }

      const linkRoot = isRecord(linkPayload) ? linkPayload : null;
      const linkData =
        linkRoot && isRecord(linkRoot.data) ? linkRoot.data : null;
      const linkAsset =
        linkData && isRecord(linkData.asset) ? linkData.asset : null;
      const assetId = asString(linkAsset?.id);
      const initialStatus = asString(linkAsset?.status);

      if (!assetId || !initialStatus) {
        setFormError(
          "The link upload response was incomplete. Try again in a moment."
        );
        setStatusMessage(null);
        return;
      }

      if (initialStatus !== "READY") {
        let ready = false;
        for (let attempt = 0; attempt < 36; attempt += 1) {
          if (attempt > 0) {
            await sleep(3_000);
          }
          setStatusMessage(
            attempt === 0
              ? "Cloudflare Stream is fetching and checking the media…"
              : `Cloudflare Stream is still processing the link (check ${
                  attempt + 1
                } of 36)…`
          );

          const completeResponse = await postJson("/api/uploads/complete", {
            assetId,
          });
          const completePayload = await readJson(completeResponse);

          if (completeResponse.ok) {
            const completeRoot = isRecord(completePayload)
              ? completePayload
              : null;
            const completeData =
              completeRoot && isRecord(completeRoot.data)
                ? completeRoot.data
                : null;
            const completeAsset =
              completeData && isRecord(completeData.asset)
                ? completeData.asset
                : null;
            if (asString(completeAsset?.status) === "READY") {
              ready = true;
              break;
            }
          }

          const apiError = readApiError(completePayload);
          if (
            completeResponse.status === 409 &&
            apiError?.code === "UPLOAD_NOT_READY"
          ) {
            continue;
          }

          setFormError(
            apiError
              ? formatApiError(apiError)
              : "Cloudflare Stream could not finish processing that link."
          );
          setStatusMessage(null);
          return;
        }

        if (!ready) {
          setFormError(
            "Cloudflare Stream is still processing that link. It remains saved as pending; reload this page in a moment to check its status."
          );
          setStatusMessage(null);
          return;
        }
      }

      setUrl("");
      setTitle("");
      setFormError(null);
      setStatusMessage(
        "Link uploaded to Cloudflare Stream. The asset is ready in All Assets."
      );
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Could not upload that link. Try again in a moment."
      );
      setStatusMessage(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className={styles.linkForm} onSubmit={handleSubmit} noValidate>
      {formError ? (
        <p className={styles.formError} role="alert">
          {formError}
        </p>
      ) : null}

      <Input
        id="unified-link-upload-url"
        name="url"
        type="url"
        label="Media link"
        placeholder="https://cdn.example.com/episode.mp4"
        hint="Direct MP4, MOV, WebM, MP3, WAV, M4A, or AAC links, CDN URLs, and public social media video/audio links (YouTube, TikTok, Instagram, Facebook, X, LinkedIn)."
        value={url}
        onChange={(event) => {
          setUrl(event.target.value);
          if (urlError) {
            setUrlError(null);
          }
        }}
        validateOnBlur={validateUrl}
        error={urlError ?? undefined}
        required
        disabled={isSubmitting}
        autoComplete="off"
      />

      <Input
        id="unified-link-upload-title"
        name="title"
        type="text"
        label="Title (optional)"
        placeholder="Episode title"
        hint="Defaults to the file name in the link."
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={200}
        disabled={isSubmitting}
        autoComplete="off"
      />

      <div className={styles.linkActions}>
        <Button
          type="submit"
          variant="primary"
          size="md"
          loading={isSubmitting}
          loadingLabel="Processing link"
        >
          Upload from link
        </Button>
        <p
          className={styles.linkStatus}
          role="status"
          aria-live="polite"
        >
          {statusMessage ?? ""}
        </p>
      </div>
    </form>
  );
}
