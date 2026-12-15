import "server-only";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  type ObjectStorage,
  type PresignedUpload,
  type PresignedUploadRequest,
  type SignedDownloadRequest,
  type StoredObject,
} from "./object-storage";

export interface S3ObjectStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * S3-compatible adapter. Works with AWS S3, Cloudflare R2, and Backblaze B2
 * because the PRD leaves the storage vendor open behind this interface.
 *
 * Two settings exist specifically for S3-compatible providers:
 *  - `forcePathStyle` because R2 does not use virtual-hosted bucket URLs.
 *  - `requestChecksumCalculation: "WHEN_REQUIRED"` because SDK versions after
 *    3.729 otherwise inject a CRC32 checksum header into presigned PUTs. The
 *    browser cannot compute that header, so the signature would never match.
 */
export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: S3ObjectStorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // The PRD caps provider calls at 3 attempts.
      maxAttempts: 3,
    });
  }

  async createPresignedUpload(
    request: PresignedUploadRequest
  ): Promise<PresignedUpload> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: request.key,
      ContentType: request.contentType,
    });

    // Content-Type is part of the signature, so the browser must send exactly
    // this value. Size is verified again after the upload finishes.
    const url = await getSignedUrl(this.client, command, {
      expiresIn: request.expiresInSeconds,
      signableHeaders: new Set(["content-type"]),
    });

    return {
      url,
      method: "PUT",
      headers: { "Content-Type": request.contentType },
      expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
    };
  }

  async createSignedDownloadUrl(
    request: SignedDownloadRequest
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: request.key,
      ResponseContentDisposition: request.downloadFileName
        ? `attachment; filename="${request.downloadFileName.replace(/["\\]/g, "")}"`
        : undefined,
    });

    return getSignedUrl(this.client, command, {
      expiresIn: request.expiresInSeconds,
    });
  }

  async statObject(key: string): Promise<StoredObject | null> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key })
      );

      return {
        key,
        sizeBytes: result.ContentLength ?? 0,
        contentType: result.ContentType ?? null,
        etag: result.ETag ? result.ETag.replace(/"/g, "") : null,
      };
    } catch (error) {
      if (isNotFound(error)) {
        return null;
      }
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key })
    );
  }
}

/**
 * S3 returns `NotFound` for a missing HEAD target. Some S3-compatible
 * providers report 403 instead so the bucket's contents stay private.
 */
function isNotFound(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  const named = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    named.name === "NotFound" ||
    named.name === "NoSuchKey" ||
    named.$metadata?.httpStatusCode === 404
  );
}
