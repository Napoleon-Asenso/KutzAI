import "server-only";

/**
 * The locked ObjectStorage boundary from the PRD. Every read or write of raw
 * and derived media goes through this interface so the storage vendor can
 * change without touching route handlers or domain services.
 */
export interface PresignedUploadRequest {
  key: string;
  contentType: string;
  /** Declared size. The provider must accept exactly this many bytes. */
  contentLength: number;
  expiresInSeconds: number;
}

export interface PresignedUpload {
  url: string;
  method: "PUT";
  /** Headers the browser must send or the signature will not match. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface StoredObject {
  key: string;
  sizeBytes: number;
  contentType: string | null;
  etag: string | null;
}

export interface SignedDownloadRequest {
  key: string;
  expiresInSeconds: number;
  /** Forces a download instead of an inline render. */
  downloadFileName?: string;
}

export interface ObjectStorage {
  createPresignedUpload(
    request: PresignedUploadRequest
  ): Promise<PresignedUpload>;
  createSignedDownloadUrl(request: SignedDownloadRequest): Promise<string>;
  statObject(key: string): Promise<StoredObject | null>;
  deleteObject(key: string): Promise<void>;
}

/**
 * Raised when storage is not configured, so route handlers can return a
 * setup error instead of a generic 500.
 */
export class ObjectStorageConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ObjectStorageConfigError";
  }
}
