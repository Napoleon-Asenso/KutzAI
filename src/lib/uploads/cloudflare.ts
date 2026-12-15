import "server-only";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

/**
 * Upload a file directly to Cloudflare Stream. Returns the Stream UID.
 *
 * Requires:
 *  CLOUDFLARE_API_TOKEN — API token with Stream edit permissions
 *  CLOUDFLARE_ACCOUNT_ID — Cloudflare account ID
 */
export async function uploadToCloudflare({
  file,
  apiToken,
  accountId,
}: {
  file: File;
  apiToken: string;
  accountId: string;
}): Promise<string> {
  const correlationId = createCorrelationId();

  const formData = new FormData();
  formData.append("file", file);

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/stream`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    logEvent("error", "Cloudflare upload failed", {
      correlationId,
      action: "uploads.cloudflare",
      status: response.status,
      body,
    });
    throw new Error(`Cloudflare upload failed: ${response.status}`);
  }

  const result = await response.json();
  if (!result.ok || !result.result?.uid) {
    throw new Error("Cloudflare did not return a valid Stream UID.");
  }

  return result.result.uid;
}
