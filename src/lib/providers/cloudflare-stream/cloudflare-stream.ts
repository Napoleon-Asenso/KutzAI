import "server-only";
import { z } from "zod";

const CLOUDFLARE_API_BASE = "https://api.cloudflare.com/client/v4";
const REQUEST_TIMEOUT_MS = 30_000;

const cloudflareErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
});

const cloudflareEnvelopeSchema = z.object({
  success: z.boolean(),
  errors: z.array(cloudflareErrorSchema).optional().default([]),
  result: z.unknown(),
});

const directUploadResultSchema = z.object({
  uid: z.string().min(1).max(64),
  uploadURL: z.string().url(),
});

const videoDetailsResultSchema = z.object({
  uid: z.string().min(1).max(64),
  duration: z.number().optional(),
  size: z.number().optional(),
  readyToStream: z.boolean().optional(),
  requireSignedURLs: z.boolean().optional(),
  customerCode: z.string().optional(),
  creator: z.string().optional(),
  thumbnail: z.string().optional(),
  preview: z.string().optional(),
  uploaded: z.string().optional(),
  created: z.string().optional(),
  meta: z.record(z.unknown()).optional(),
  playback: z
    .object({
      hls: z.string().optional(),
      dash: z.string().optional(),
    })
    .optional(),
  status: z
    .object({
      state: z.string().optional(),
      pctComplete: z.string().optional(),
      errorReasonCode: z.string().optional(),
      errorReasonText: z.string().optional(),
    })
    .optional(),
});

const tokenResultSchema = z.object({
  token: z.string().min(1),
});

const downloadsResultSchema = z
  .object({
    default: z
      .object({ status: z.string().optional(), url: z.string().optional() })
      .optional(),
    audio: z
      .object({ status: z.string().optional(), url: z.string().optional() })
      .optional(),
  })
  .passthrough();

export interface CloudflareStreamConfig {
  accountId: string;
  apiToken: string;
  fetchImpl?: typeof fetch;
}

export interface CloudflareStreamDirectUploadRequest {
  maxDurationSeconds: number;
  expiry?: string;
  allowedOrigins?: string[];
  creator?: string;
  meta?: Record<string, string>;
  requireSignedURLs?: boolean;
}

export interface CloudflareStreamDirectUpload {
  uid: string;
  uploadURL: string;
}

export interface CloudflareStreamCopyRequest {
  url: string;
  meta?: Record<string, string>;
  requireSignedURLs?: boolean;
  creator?: string;
  allowedOrigins?: string[];
}

export interface CloudflareStreamTusUploadRequest {
  uploadLength: number;
  uploadMetadata?: string;
  creator?: string;
  allowedOrigins?: string[];
}

export interface CloudflareStreamTusUpload {
  uid: string;
  tusUrl: string;
}

export interface CloudflareStreamVideo {
  uid: string;
  durationSeconds: number | null;
  sizeBytes: number | null;
  statusState: string;
  errorReasonCode: string | null;
  errorReasonText: string | null;
  percentComplete: number | null;
  readyToStream: boolean;
  requireSignedURLs: boolean;
  customerCode: string | null;
  creator: string | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  hlsUrl: string | null;
  dashUrl: string | null;
  meta: Record<string, unknown>;
  uploadedAt: string | null;
  createdAt: string | null;
}

export interface CloudflareStreamDownloadRequest {
  uid: string;
  expiresInSeconds: number;
  fileName?: string;
  audioOnly?: boolean;
}

export interface CloudflareStream {
  createDirectUpload(
    request: CloudflareStreamDirectUploadRequest
  ): Promise<CloudflareStreamDirectUpload>;
  copyVideoFromUrl(
    request: CloudflareStreamCopyRequest
  ): Promise<CloudflareStreamVideo>;
  createTusUpload(
    request: CloudflareStreamTusUploadRequest
  ): Promise<CloudflareStreamTusUpload>;
  getVideo(uid: string): Promise<CloudflareStreamVideo | null>;
  deleteVideo(uid: string): Promise<void>;
  createDownloadUrl(request: CloudflareStreamDownloadRequest): Promise<string>;
}

export class CloudflareStreamConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudflareStreamConfigError";
  }
}

export class CloudflareStreamApiError extends Error {
  readonly status: number;
  readonly errorCode: number | null;

  constructor(message: string, status: number, errorCode: number | null) {
    super(message);
    this.name = "CloudflareStreamApiError";
    this.status = status;
    this.errorCode = errorCode;
  }
}

export class CloudflareStreamClient implements CloudflareStream {
  private readonly accountId: string;
  private readonly apiToken: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: CloudflareStreamConfig) {
    if (!config.accountId || !config.apiToken) {
      throw new CloudflareStreamConfigError(
        "Cloudflare Stream is not configured."
      );
    }
    this.accountId = config.accountId;
    this.apiToken = config.apiToken;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async createDirectUpload(
    request: CloudflareStreamDirectUploadRequest
  ): Promise<CloudflareStreamDirectUpload> {
    const body: Record<string, unknown> = {
      maxDurationSeconds: request.maxDurationSeconds,
    };
    if (request.expiry) {
      body.expiry = request.expiry;
    }
    if (request.allowedOrigins && request.allowedOrigins.length > 0) {
      body.allowedOrigins = request.allowedOrigins;
    }
    if (request.creator) {
      body.creator = request.creator;
    }
    if (request.meta && Object.keys(request.meta).length > 0) {
      body.meta = request.meta;
    }
    if (request.requireSignedURLs !== undefined) {
      body.requireSignedURLs = request.requireSignedURLs;
    }

    const result = await this.request("/stream/direct_upload", {
      method: "POST",
      body: JSON.stringify(body),
    });

    const parsed = directUploadResultSchema.safeParse(result);
    if (!parsed.success) {
      throw new CloudflareStreamApiError(
        "Cloudflare Stream returned an invalid direct upload response.",
        200,
        null
      );
    }

    return parsed.data;
  }

  async copyVideoFromUrl(
    request: CloudflareStreamCopyRequest
  ): Promise<CloudflareStreamVideo> {
    const body: Record<string, unknown> = {
      url: request.url,
    };
    if (request.meta && Object.keys(request.meta).length > 0) {
      body.meta = request.meta;
    }
    if (request.requireSignedURLs !== undefined) {
      body.requireSignedURLs = request.requireSignedURLs;
    }
    if (request.creator) {
      body.creator = request.creator;
    }
    if (request.allowedOrigins && request.allowedOrigins.length > 0) {
      body.allowedOrigins = request.allowedOrigins;
    }

    const result = await this.request("/stream/copy", {
      method: "POST",
      body: JSON.stringify(body),
    });

    return this.normalizeVideoResult(
      result,
      "Cloudflare Stream returned an invalid link upload response."
    );
  }

  async createTusUpload(
    request: CloudflareStreamTusUploadRequest
  ): Promise<CloudflareStreamTusUpload> {
    const headers: Record<string, string> = {
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(request.uploadLength),
      Authorization: `Bearer ${this.apiToken}`,
    };
    if (request.uploadMetadata) {
      headers["Upload-Metadata"] = request.uploadMetadata;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(
        `${CLOUDFLARE_API_BASE}/accounts/${encodeURIComponent(this.accountId)}/stream?direct_user=true`,
        {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }
      );
    } catch (error) {
      throw new CloudflareStreamApiError(
        `Cloudflare Stream tus upload request failed: ${
          error instanceof Error ? error.name : "NetworkError"
        }`,
        0,
        null
      );
    }

    const location = response.headers.get("Location");
    if (!location) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const envelope = cloudflareEnvelopeSchema.safeParse(payload);
      const firstError = envelope.success ? envelope.data.errors[0] : null;
      throw new CloudflareStreamApiError(
        firstError?.message ?? "Cloudflare Stream did not return a tus upload URL.",
        response.status,
        firstError?.code ?? null
      );
    }

    // Location URL is like .../stream/{uid}/tus; extract the uid.
    const pathSegments = location.split("/");
    const uidIndex = pathSegments.indexOf("stream");
    const uid =
      uidIndex !== -1 && uidIndex + 1 < pathSegments.length
        ? pathSegments[uidIndex + 1]
        : null;

    if (!uid) {
      throw new CloudflareStreamApiError(
        "Cloudflare Stream tus response did not include a video uid.",
        response.status,
        null
      );
    }

    return { uid, tusUrl: location };
  }

  async getVideo(uid: string): Promise<CloudflareStreamVideo | null> {
    try {
      const result = await this.request(
        `/stream/${encodeURIComponent(uid)}`,
        { method: "GET" }
      );
      if (result === null) {
        return null;
      }

      return this.normalizeVideoResult(
        result,
        "Cloudflare Stream returned invalid video details."
      );
    } catch (error) {
      if (error instanceof CloudflareStreamApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  private normalizeVideoResult(
    result: unknown,
    invalidMessage: string
  ): CloudflareStreamVideo {
    const parsed = videoDetailsResultSchema.safeParse(result);
    if (!parsed.success) {
      throw new CloudflareStreamApiError(invalidMessage, 200, null);
    }

    const data = parsed.data;
    return {
      uid: data.uid,
      durationSeconds:
        typeof data.duration === "number" && data.duration > 0
          ? data.duration
          : null,
      sizeBytes:
        typeof data.size === "number" && data.size > 0 ? data.size : null,
      statusState: data.status?.state ?? "unknown",
      errorReasonCode: data.status?.errorReasonCode ?? null,
      errorReasonText: data.status?.errorReasonText ?? null,
      percentComplete: (() => {
        if (data.status?.pctComplete === undefined) {
          return null;
        }
        const parsedPercent = Number(data.status.pctComplete);
        return Number.isFinite(parsedPercent) ? parsedPercent : null;
      })(),
      readyToStream: data.readyToStream ?? false,
      requireSignedURLs: data.requireSignedURLs ?? false,
      customerCode: data.customerCode ?? null,
      creator: data.creator ?? null,
      thumbnailUrl: data.thumbnail ?? null,
      previewUrl: data.preview ?? null,
      hlsUrl: data.playback?.hls ?? null,
      dashUrl: data.playback?.dash ?? null,
      meta: data.meta ?? {},
      uploadedAt: data.uploaded ?? null,
      createdAt: data.created ?? null,
    };
  }

  async deleteVideo(uid: string): Promise<void> {
    try {
      await this.request(`/stream/${encodeURIComponent(uid)}`, {
        method: "DELETE",
      });
    } catch (error) {
      if (error instanceof CloudflareStreamApiError && error.status === 404) {
        return;
      }
      throw error;
    }
  }

  async createDownloadUrl(
    request: CloudflareStreamDownloadRequest
  ): Promise<string> {
    const video = await this.getVideo(request.uid);
    if (!video) {
      throw new CloudflareStreamApiError(
        "Cloudflare Stream video was not found.",
        404,
        null
      );
    }

    const downloadPath = request.audioOnly
      ? `/stream/${encodeURIComponent(request.uid)}/downloads/audio`
      : `/stream/${encodeURIComponent(request.uid)}/downloads`;
    const result = await this.request(downloadPath, { method: "POST" });
    const parsedDownloads = downloadsResultSchema.safeParse(result ?? {});
    const downloadEntry = parsedDownloads.success
      ? request.audioOnly
        ? parsedDownloads.data.audio ?? parsedDownloads.data.default
        : parsedDownloads.data.default ?? parsedDownloads.data.audio
      : undefined;

    const providerDownloadUrl = downloadEntry?.url ?? null;
    const defaultFileName = request.audioOnly ? "audio.m4a" : "default.mp4";

    let target: string | null = providerDownloadUrl;
    if (video.requireSignedURLs) {
      const tokenResult = await this.request(
        `/stream/${encodeURIComponent(request.uid)}/token`,
        {
          method: "POST",
          body: JSON.stringify({
            downloadable: true,
            exp: Math.floor(Date.now() / 1000) + request.expiresInSeconds,
          }),
        }
      );
      const parsedToken = tokenResultSchema.safeParse(tokenResult);
      if (!parsedToken.success) {
        throw new CloudflareStreamApiError(
          "Cloudflare Stream returned an invalid download token.",
          200,
          null
        );
      }

      if (!video.customerCode) {
        throw new CloudflareStreamApiError(
          "Cloudflare Stream video is missing its customer code.",
          200,
          null
        );
      }

      const mediaPath = request.audioOnly
        ? "/downloads/audio.m4a"
        : "/downloads/default.mp4";
      target = `https://customer-${video.customerCode}.cloudflarestream.com/${parsedToken.data.token}${mediaPath}`;
    }

    if (!target) {
      if (!video.customerCode) {
        throw new CloudflareStreamApiError(
          "Cloudflare Stream video has no download URL.",
          200,
          null
        );
      }
      const mediaPath = request.audioOnly
        ? "/downloads/audio.m4a"
        : "/downloads/default.mp4";
      target = `https://customer-${video.customerCode}.cloudflarestream.com/${encodeURIComponent(request.uid)}${mediaPath}`;
    }

    const url = new URL(target);
    if (!url.pathname.includes("/downloads/")) {
      url.pathname = `${url.pathname.replace(/\/$/, "")}/downloads/${defaultFileName}`;
    }
    if (request.fileName) {
      const safeName = request.fileName
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9-_]/g, "_")
        .slice(0, 100);
      if (safeName) {
        url.searchParams.set("filename", safeName);
      }
    }
    return url.toString();
  }

  private async request(
    path: string,
    init: { method: string; body?: string }
  ): Promise<unknown> {
    const url = `${CLOUDFLARE_API_BASE}/accounts/${encodeURIComponent(this.accountId)}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiToken}`,
      Accept: "application/json",
    };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: init.method,
        headers,
        body: init.body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new CloudflareStreamApiError(
        `Cloudflare Stream request failed: ${
          error instanceof Error ? error.name : "NetworkError"
        }`,
        0,
        null
      );
    }

    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    const envelope = cloudflareEnvelopeSchema.safeParse(payload);
    if (!envelope.success) {
      throw new CloudflareStreamApiError(
        "Cloudflare Stream returned an unexpected response.",
        response.status,
        null
      );
    }

    if (!response.ok || !envelope.data.success) {
      const firstError = envelope.data.errors[0];
      throw new CloudflareStreamApiError(
        firstError?.message ?? "Cloudflare Stream request failed.",
        response.status,
        firstError?.code ?? null
      );
    }

    return envelope.data.result;
  }
}
