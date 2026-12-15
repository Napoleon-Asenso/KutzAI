import "server-only";
import { getServerEnv } from "@/lib/config/env";
import {
  type ObjectStorage,
  ObjectStorageConfigError,
} from "./object-storage";
import { S3ObjectStorage } from "./s3-object-storage";

let cachedStorage: ObjectStorage | null = null;

/**
 * Resolve the storage adapter from the locked S3 environment names. Storage is
 * optional at boot so the app can run before the bucket is provisioned; routes
 * that need it return a setup error instead of crashing the build.
 */
export function getObjectStorage(): ObjectStorage {
  if (cachedStorage) {
    return cachedStorage;
  }

  const env = getServerEnv();
  const missing = [
    ["S3_ENDPOINT", env.S3_ENDPOINT],
    ["S3_BUCKET", env.S3_BUCKET],
    ["S3_ACCESS_KEY_ID", env.S3_ACCESS_KEY_ID],
    ["S3_SECRET_ACCESS_KEY", env.S3_SECRET_ACCESS_KEY],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new ObjectStorageConfigError(
      `Object storage is not configured. Missing: ${missing.join(", ")}.`
    );
  }

  cachedStorage = new S3ObjectStorage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });

  return cachedStorage;
}

export function resetObjectStorageForTests(): void {
  cachedStorage = null;
}

export {
  type ObjectStorage,
  ObjectStorageConfigError,
  type PresignedUpload,
  type StoredObject,
} from "./object-storage";
