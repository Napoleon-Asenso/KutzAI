"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import styles from "./assets-view.module.css";

const CSRF_HEADER_NAME = "x-fluxai-csrf";

interface PendingAssetStatusProps {
  assetId: string;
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

/**
 * Lets a user resume checking a pending Cloudflare Stream upload after a page
 * reload or after the link form's polling window ends.
 */
export function PendingAssetStatus({
  assetId,
  csrfToken,
}: PendingAssetStatusProps) {
  const router = useRouter();
  const [isChecking, setIsChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function checkStatus() {
    if (isChecking) {
      return;
    }

    setIsChecking(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/uploads/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [CSRF_HEADER_NAME]: csrfToken,
        },
        body: JSON.stringify({ assetId }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (response.ok) {
        const data =
          isRecord(payload) && isRecord(payload.data) ? payload.data : null;
        const asset =
          data && isRecord(data.asset) ? data.asset : null;
        if (asString(asset?.status) === "READY") {
          setMessage("Ready.");
          router.refresh();
        } else {
          setMessage("The media is still processing.");
        }
        return;
      }

      const apiError = readApiError(payload);
      if (apiError?.code === "UPLOAD_NOT_READY") {
        setMessage(
          "Cloudflare Stream is still processing this media. Check again in a moment."
        );
        return;
      }

      setError(
        apiError
          ? formatApiError(apiError)
          : "Could not check this upload. Try again in a moment."
      );

      if (apiError?.code !== "RATE_LIMITED") {
        router.refresh();
      }
    } catch {
      setError("Could not check this upload. Try again in a moment.");
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <div className={styles.pendingStatus}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        loading={isChecking}
        loadingLabel="Checking status"
        onClick={checkStatus}
      >
        Check status
      </Button>
      {error ? (
        <p className={styles.pendingError} role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className={styles.pendingMessage} role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
    </div>
  );
}
