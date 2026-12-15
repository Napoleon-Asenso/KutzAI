import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { S3ObjectStorage } from "../../src/lib/providers/object-storage/s3-object-storage";

/**
 * Presigning is offline: it computes a SigV4 signature without calling the
 * provider. That makes the exact query string testable without credentials,
 * which matters because a wrong preset breaks every browser upload silently.
 */
function createStorage() {
  return new S3ObjectStorage({
    endpoint: "https://account123.r2.cloudflarestorage.com",
    region: "auto",
    bucket: "fluxai-media",
    accessKeyId: "AKIAEXAMPLEKEY",
    secretAccessKey: "example-secret-key-value",
  });
}

describe("S3 object storage presigning", () => {
  it("produces a signed path-style PUT URL", async () => {
    const presigned = await createStorage().createPresignedUpload({
      key: "raw/ws_1/upload_1/episode.mp3",
      contentType: "audio/mpeg",
      contentLength: 1024,
      expiresInSeconds: 900,
    });

    const url = new URL(presigned.url);

    assert.equal(presigned.method, "PUT");
    assert.equal(url.protocol, "https:");
    assert.equal(url.host, "account123.r2.cloudflarestorage.com");
    assert.equal(url.pathname, "/fluxai-media/raw/ws_1/upload_1/episode.mp3");
    assert.equal(url.searchParams.get("X-Amz-Algorithm"), "AWS4-HMAC-SHA256");
    assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
    assert.ok(url.searchParams.get("X-Amz-Signature"));
  });

  it("signs content-type so the browser must send the declared type", async () => {
    const presigned = await createStorage().createPresignedUpload({
      key: "raw/ws_1/upload_1/episode.mp3",
      contentType: "audio/mpeg",
      contentLength: 1024,
      expiresInSeconds: 900,
    });

    const url = new URL(presigned.url);
    assert.equal(
      url.searchParams.get("X-Amz-SignedHeaders"),
      "content-type;host"
    );
    assert.equal(presigned.headers["Content-Type"], "audio/mpeg");
  });

  it("does not add checksum parameters that S3-compatible providers reject", async () => {
    const presigned = await createStorage().createPresignedUpload({
      key: "raw/ws_1/upload_1/episode.mp3",
      contentType: "audio/mpeg",
      contentLength: 1024,
      expiresInSeconds: 900,
    });

    const url = new URL(presigned.url);
    const checksumParams = [...url.searchParams.keys()].filter((key) =>
      key.toLowerCase().includes("checksum")
    );

    assert.deepEqual(checksumParams, []);
  });

  it("encodes spaces in the object key", async () => {
    const presigned = await createStorage().createPresignedUpload({
      key: "raw/ws_1/upload_1/Episode 12 Final.mp3",
      contentType: "audio/mpeg",
      contentLength: 10,
      expiresInSeconds: 60,
    });

    const url = new URL(presigned.url);
    assert.equal(
      decodeURIComponent(url.pathname),
      "/fluxai-media/raw/ws_1/upload_1/Episode 12 Final.mp3"
    );
    assert.ok(!url.pathname.includes(" "));
  });

  it("expires the presigned URL at the requested time", async () => {
    const before = Date.now();
    const presigned = await createStorage().createPresignedUpload({
      key: "raw/ws_1/upload_1/episode.mp3",
      contentType: "audio/mpeg",
      contentLength: 10,
      expiresInSeconds: 120,
    });

    const delta = presigned.expiresAt.getTime() - before;
    assert.ok(delta >= 119_000, `expected ~120s, got ${delta}ms`);
    assert.ok(delta <= 121_000, `expected ~120s, got ${delta}ms`);
  });

  it("signs a download URL with a sanitized attachment name", async () => {
    const url = new URL(
      await createStorage().createSignedDownloadUrl({
        key: "raw/ws_1/upload_1/episode.mp3",
        expiresInSeconds: 900,
        downloadFileName: 'episode "final" copy.mp3',
      })
    );

    assert.equal(url.searchParams.get("X-Amz-Expires"), "900");
    assert.equal(
      url.searchParams.get("response-content-disposition"),
      'attachment; filename="episode final copy.mp3"'
    );
  });
});
