import "server-only";
import { getServerEnv } from "@/lib/config/env";
import {
  CloudflareStreamClient,
  CloudflareStreamConfigError,
  type CloudflareStream,
} from "./cloudflare-stream";

let cachedStream: CloudflareStream | null = null;

/**
 * Resolve the Cloudflare Stream adapter from server-only environment names.
 * Upload URLs are created on the server; file bytes go browser-to-Cloudflare.
 */
export function getCloudflareStream(): CloudflareStream {
  if (cachedStream) {
    return cachedStream;
  }

  const env = getServerEnv();
  const missing = [
    ["CLOUDFLARE_API_TOKEN", env.CLOUDFLARE_API_TOKEN],
    ["CLOUDFLARE_ACCOUNT_ID", env.CLOUDFLARE_ACCOUNT_ID],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new CloudflareStreamConfigError(
      `Cloudflare Stream is not configured. Missing: ${missing.join(", ")}.`
    );
  }

  cachedStream = new CloudflareStreamClient({
    apiToken: env.CLOUDFLARE_API_TOKEN,
    accountId: env.CLOUDFLARE_ACCOUNT_ID,
  });

  return cachedStream;
}

export function resetCloudflareStreamForTests(): void {
  cachedStream = null;
}

export {
  CloudflareStreamApiError,
  CloudflareStreamClient,
  CloudflareStreamConfigError,
  type CloudflareStream,
  type CloudflareStreamCopyRequest,
  type CloudflareStreamDirectUpload,
  type CloudflareStreamDirectUploadRequest,
  type CloudflareStreamDownloadRequest,
  type CloudflareStreamTusUpload,
  type CloudflareStreamTusUploadRequest,
  type CloudflareStreamVideo,
} from "./cloudflare-stream";
