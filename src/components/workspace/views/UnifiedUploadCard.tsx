"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";

// App-wide upload cap: no source larger than 2 GB can be uploaded.
// R2 supports single PUT up to 5 GiB; 2 GB fits comfortably in one PUT.
const ABSOLUTE_UPLOAD_CAP_BYTES = 2 * 1024 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

type UploadMode = "video" | "link";

interface UnifiedUploadCardProps {
  csrfToken: string;
  maxUploadBytes: number;
}

function getFileExtension(name: string): string | null {
  const parts = name.split(".");
  if (parts.length < 2) return null;
  return parts.pop()?.toLowerCase() ?? null;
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
    label: "Video",
    buttonText: "Select video file",
    accept: ".mp4,.mov,.webm",
  },
  link: {
    label: "Link",
    buttonText: "Upload from link",
    accept: "",
  },
};

/**
 * Single unified upload card with two upload methods: paste a media link
 * or upload a file from the device. Both methods live in this one card;
 * there is no separate "large upload" zone. Links can be any size, and
 * device videos are capped at 2 GB.
 */
export function UnifiedUploadCard({
  csrfToken,
  maxUploadBytes,
}: UnifiedUploadCardProps) {
  const [mode, setMode] = useState<UploadMode>("video");

  return (
    <Card>
      <div className={styles.linkForm}>
        <div>
          <h2 className={styles.linkTitle}>Upload media</h2>
        </div>

        <div
          className={styles.modeButtons}
          role="group"
          aria-label="Upload method"
        >
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "link"}
            onClick={() => setMode("link")}
          >
            Paste link
          </button>
          <button
            type="button"
            className={styles.modeButton}
            aria-pressed={mode === "video"}
            onClick={() => setMode("video")}
          >
            Upload video
          </button>
        </div>

        {mode === "video" && (
          <DragDropZone
            csrfToken={csrfToken}
            maxUploadBytes={maxUploadBytes}
            buttonText={MODE_CONFIG.video.buttonText}
            accept={MODE_CONFIG.video.accept}
          />
        )}

        {mode === "link" && (
          <LinkUploadSection csrfToken={csrfToken} />
        )}
      </div>
    </Card>
  );
}

/* ── Drag & drop video (same UI for small and large videos) ── */

interface DragDropZoneProps {
  csrfToken: string;
  maxUploadBytes: number;
  buttonText: string;
  accept: string;
}

function DragDropZone({
  csrfToken,
  maxUploadBytes,
  buttonText,
  accept,
}: DragDropZoneProps) {
  const router = useRouter();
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
        message: `Unsupported file "${file.name}". Allowed: MP4, MOV, WebM video.`,
      };
    }

    if (!VIDEO_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        message: `Unsupported file type ".${ext}". Allowed: MP4, MOV, WebM video.`,
      };
    }

    const effectiveLimit = Math.min(maxUploadBytes, ABSOLUTE_UPLOAD_CAP_BYTES);
    if (file.size > effectiveLimit) {
      return {
        ok: false,
        message: `File "${file.name}" exceeds the 2 GB upload cap.`,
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

      // Request an R2 presigned PUT URL from our server.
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

      // PUT the file bytes straight to R2. The file never passes through
      // fluxAi servers or PostgreSQL.
      const uploadResponse = await fetch(uploadURL, {
        method: "PUT",
        headers: {
          "Content-Type": mimeType,
        },
        body: file,
      });

      if (!uploadResponse.ok) {
        // Log just enough to diagnose CORS / presigned URL issues without
        // exposing signature query params or secrets.
        const uploadUrl = new URL(uploadURL);
        const safeHost = uploadUrl.hostname;
        console.error(
          `R2 PUT failed: status=${uploadResponse.status} statusText="${uploadResponse.statusText}" host="${safeHost}"`
        );
        throw new Error(
          `Upload to storage failed (HTTP ${uploadResponse.status}). Check your R2 CORS configuration and try again.`
        );
      }

      setUploadProgress((prev) => ({ ...prev, [fileId]: 85 }));

      // Tell our server the upload finished so it can verify via HeadObject
      // and save the lightweight metadata record.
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
      router.refresh();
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
          Cloudflare R2 storage. Supports MP4, MOV, WebM video up to 2 GB per file.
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

/* ── Link upload (any size) ── */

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
