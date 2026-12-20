"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";
const POLL_DELAY_MS = 3_000;
const MAX_POLL_ATTEMPTS = 36;

const LINK_FIELD_ERROR_CODES = new Set([
  "INVALID_LINK_URL",
  "UNSAFE_LINK_URL",
  "LINK_HOST_UNRESOLVED",
  "UNSUPPORTED_LINK_PAGE",
  "UNSUPPORTED_LINK_TYPE",
]);

interface LinkUploadFormProps {
  csrfToken: string;
}

interface ApiErrorInfo {
  code: string | null;
  message: string;
  nextAction: string | null;
  correlationId: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function readApiError(payload: unknown): ApiErrorInfo | null {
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

function formatApiError(error: ApiErrorInfo): string {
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

export function LinkUploadForm({ csrfToken }: LinkUploadFormProps) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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
        for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
          if (attempt > 0) {
            await sleep(POLL_DELAY_MS);
          }
          setStatusMessage(
            attempt === 0
              ? "Cloudflare Stream is fetching and checking the media…"
              : `Cloudflare Stream is still processing the link (check ${
                  attempt + 1
                } of ${MAX_POLL_ATTEMPTS})…`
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
          router.refresh();
          return;
        }

        if (!ready) {
          setFormError(
            "Cloudflare Stream is still processing that link. It remains saved as pending; reload this page in a moment to check its status."
          );
          setStatusMessage(null);
          router.refresh();
          return;
        }
      }

      setUrl("");
      setTitle("");
      setFormError(null);
      setStatusMessage(
        "Link uploaded to Cloudflare Stream. The asset is ready in All Assets."
      );
      router.refresh();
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
    <Card>
      <form className={styles.linkForm} onSubmit={handleSubmit} noValidate>
        <div>
          <h2 className={styles.linkTitle}>Upload from link</h2>
          <p className={styles.dropDesc}>
            Paste a direct video or audio link and Cloudflare Stream will fetch
            it for you. Only lightweight metadata is saved in PostgreSQL.
          </p>
        </div>

        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}

        <Input
          id="link-upload-url"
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
          id="link-upload-title"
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
    </Card>
  );
}
