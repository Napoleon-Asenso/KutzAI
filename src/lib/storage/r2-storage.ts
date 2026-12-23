import "server-only";
import {
  S3Client,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getServerEnv } from "@/lib/config/env";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

/**
 * Cloudflare R2 is S3-compatible. We use the AWS SDK client pointed at the R2
 * endpoint with `region: "auto"`. Zero audio/video bytes pass through this
 * server; only presigned URLs are generated. The browser uploads/downloads
 * directly to/from R2.
 */
export interface R2StorageConfig {
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
}

export interface PresignedPutUrl {
  uploadUrl: string;
  r2Key: string;
  expiresAt: string;
}

export interface PresignedGetUrl {
  downloadUrl: string;
  expiresAt: string;
}

export interface HeadObjectResult {
  contentLength: number;
  contentType: string;
  lastModified: Date | null;
  eTag: string | null;
}

export class R2Storage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: R2StorageConfig) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: "auto",
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      // R2 requires path-style addressing for virtual-hosted-style buckets.
      forcePathStyle: true,
    });
    this.bucket = config.bucket;
  }

  /**
   * Generate a short-lived presigned PUT URL for direct browser-to-R2 upload.
   * No media bytes touch this server.
   */
  async getPresignedPutUrl(
    r2Key: string,
    contentType: string,
    expiresInSeconds: number
  ): Promise<PresignedPutUrl> {
    const correlationId = createCorrelationId();
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: r2Key,
      ContentType: contentType,
    });

    let uploadUrl: string;
    try {
      uploadUrl = await getSignedUrl(this.client, command, {
        expiresIn: expiresInSeconds,
      });
    } catch (error) {
      logEvent("error", "R2 presigned PUT URL generation failed", {
        correlationId,
        r2Key,
        contentType,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    return {
      uploadUrl,
      r2Key,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    };
  }

  /**
   * Generate a short-lived presigned GET URL for playback or downstream
   * consumption (e.g. FastAPI/Celery). No media bytes touch this server.
   */
  async getPresignedGetUrl(
    r2Key: string,
    expiresInSeconds: number
  ): Promise<PresignedGetUrl> {
    const correlationId = createCorrelationId();
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: r2Key,
    });

    let downloadUrl: string;
    try {
      downloadUrl = await getSignedUrl(this.client, command, {
        expiresIn: expiresInSeconds,
      });
    } catch (error) {
      logEvent("error", "R2 presigned GET URL generation failed", {
        correlationId,
        r2Key,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    return {
      downloadUrl,
      expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
    };
  }

  /**
   * Head an object in R2 to verify it exists and return its metadata.
   * Used after a browser direct PUT to confirm the upload completed.
   */
  async headObject(r2Key: string): Promise<HeadObjectResult> {
    const correlationId = createCorrelationId();
    const command = new HeadObjectCommand({
      Bucket: this.bucket,
      Key: r2Key,
    });

    interface HeadObjectResponse {
      ContentLength?: number;
      ContentType?: string;
      LastModified?: Date;
      ETag?: string;
    }

    let response: HeadObjectResponse;
    try {
      response = await this.client.send(command);
    } catch (error) {
      logEvent("error", "R2 head object failed", {
        correlationId,
        r2Key,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }

    return {
      contentLength: response.ContentLength ?? 0,
      contentType: response.ContentType ?? "",
      lastModified: response.LastModified ?? null,
      eTag: response.ETag ?? null,
    };
  }

  /**
   * Delete an object from R2. Best-effort — if the object doesn't exist, the
   * command still succeeds (S3-style delete is idempotent).
   */
  async deleteObject(r2Key: string): Promise<void> {
    const correlationId = createCorrelationId();
    const command = new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: r2Key,
    });

    try {
      await this.client.send(command);
    } catch (error) {
      logEvent("error", "R2 delete object failed", {
        correlationId,
        r2Key,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      throw error;
    }
  }
}

let cachedR2: R2Storage | null = null;

/**
 * Resolve the R2 adapter from server-only environment names. Credentials stay
 * server-side; the browser never sees them.
 */
export function getR2Storage(): R2Storage {
  if (cachedR2) {
    return cachedR2;
  }

  const env = getServerEnv();
  const missing = [
    ["CLOUDFLARE_R2_ACCESS_KEY_ID", env.CLOUDFLARE_R2_ACCESS_KEY_ID],
    ["CLOUDFLARE_R2_SECRET_ACCESS_KEY", env.CLOUDFLARE_R2_SECRET_ACCESS_KEY],
    ["CLOUDFLARE_R2_BUCKET_NAME", env.CLOUDFLARE_R2_BUCKET_NAME],
    ["CLOUDFLARE_R2_ENDPOINT", env.CLOUDFLARE_R2_ENDPOINT],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new Error(
      `Cloudflare R2 is not configured. Missing: ${missing.join(", ")}.`
    );
  }

  cachedR2 = new R2Storage({
    accessKeyId: env.CLOUDFLARE_R2_ACCESS_KEY_ID,
    secretAccessKey: env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    bucket: env.CLOUDFLARE_R2_BUCKET_NAME,
    endpoint: env.CLOUDFLARE_R2_ENDPOINT,
  });

  return cachedR2;
}

export function resetR2StorageForTests(): void {
  cachedR2 = null;
}
