import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CloudflareStreamApiError,
  CloudflareStreamClient,
} from "../../src/lib/providers/cloudflare-stream/cloudflare-stream";

interface CapturedRequest {
  url: string;
  method: string;
  authorization: string | null;
  body: string | null;
}

function createFetchStub(handler: (request: CapturedRequest) => Response) {
  const requests: CapturedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: CapturedRequest = {
      url: String(input),
      method: init?.method ?? "GET",
      authorization: new Headers(init?.headers).get("authorization"),
      body: typeof init?.body === "string" ? init.body : null,
    };
    requests.push(request);
    return handler(request);
  }) as typeof fetch;

  return { requests, fetchImpl };
}

function envelope(result: unknown, status = 200, success = true): Response {
  return new Response(
    JSON.stringify({
      success,
      errors: success ? [] : [{ code: 10000, message: "Authentication error" }],
      result,
    }),
    {
      status,
      headers: { "content-type": "application/json" },
    }
  );
}

describe("Cloudflare Stream client", () => {
  it("creates a one-time direct creator upload URL with authenticated metadata", async () => {
    const stub = createFetchStub(() =>
      envelope({
        uid: "f65014bc6ff5419ea86e7972a047ba22",
        uploadURL:
          "https://upload.videodelivery.net/f65014bc6ff5419ea86e7972a047ba22",
      })
    );
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    const result = await client.createDirectUpload({
      maxDurationSeconds: 3600,
      expiry: "2026-12-20T12:00:00.000Z",
      allowedOrigins: ["localhost:3000"],
      creator: "user-1",
      meta: { title: "Episode 1", workspaceId: "ws-1" },
      requireSignedURLs: true,
    });

    assert.equal(result.uid, "f65014bc6ff5419ea86e7972a047ba22");
    assert.ok(result.uploadURL.startsWith("https://upload.videodelivery.net/"));
    assert.equal(stub.requests.length, 1);
    const request = stub.requests[0];
    assert.ok(request);
    assert.equal(request.method, "POST");
    assert.equal(
      request.url,
      "https://api.cloudflare.com/client/v4/accounts/account-123/stream/direct_upload"
    );
    assert.equal(request.authorization, "Bearer test-token");
    assert.ok(request.body);
    assert.deepEqual(JSON.parse(request.body), {
      maxDurationSeconds: 3600,
      expiry: "2026-12-20T12:00:00.000Z",
      allowedOrigins: ["localhost:3000"],
      creator: "user-1",
      meta: { title: "Episode 1", workspaceId: "ws-1" },
      requireSignedURLs: true,
    });
  });

  it("maps Cloudflare video details and returns null for unknown uids", async () => {
    const stub = createFetchStub((request) => {
      if (request.url.endsWith("/stream/missing")) {
        return envelope(null, 404, false);
      }
      return envelope({
        uid: "video-1",
        duration: 42.5,
        size: 2048,
        readyToStream: true,
        requireSignedURLs: true,
        customerCode: "abc123",
        thumbnail: "https://customer-abc123.cloudflarestream.com/thumb.jpg",
        preview: "https://customer-abc123.cloudflarestream.com/preview",
        playback: {
          hls: "https://customer-abc123.cloudflarestream.com/manifest/video.m3u8",
        },
        status: { state: "ready", pctComplete: "100" },
        meta: { title: "Stored title" },
      });
    });
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    const video = await client.getVideo("video-1");
    assert.ok(video);
    assert.equal(video.uid, "video-1");
    assert.equal(video.durationSeconds, 42.5);
    assert.equal(video.sizeBytes, 2048);
    assert.equal(video.statusState, "ready");
    assert.equal(video.requireSignedURLs, true);
    assert.equal(video.customerCode, "abc123");
    assert.equal(video.meta.title, "Stored title");
    assert.equal(video.percentComplete, 100);

    const missing = await client.getVideo("missing");
    assert.equal(missing, null);
  });

  it("generates a downloadable signed URL for private videos", async () => {
    const stub = createFetchStub((request) => {
      if (request.method === "GET" && request.url.endsWith("/stream/video-1")) {
        return envelope({
          uid: "video-1",
          requireSignedURLs: true,
          customerCode: "abc123",
          status: { state: "ready" },
        });
      }
      if (request.url.endsWith("/downloads")) {
        return envelope({
          default: {
            status: "ready",
            url: "https://customer-abc123.cloudflarestream.com/video-1/downloads/default.mp4",
          },
        });
      }
      if (request.url.endsWith("/token")) {
        return envelope({ token: "signed-token" });
      }
      return envelope(null, 500, false);
    });
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    const url = await client.createDownloadUrl({
      uid: "video-1",
      expiresInSeconds: 900,
      fileName: "Episode 1: Final?",
    });

    assert.equal(
      url,
      "https://customer-abc123.cloudflarestream.com/signed-token/downloads/default.mp4?filename=Episode_1__Final_"
    );
    const tokenRequest = stub.requests.find((request) =>
      request.url.endsWith("/token")
    );
    assert.ok(tokenRequest);
    assert.ok(tokenRequest.body);
    const tokenBody = JSON.parse(tokenRequest.body);
    assert.equal(tokenBody.downloadable, true);
    assert.ok(tokenBody.exp > Math.floor(Date.now() / 1000));
  });

  it("copies a remote media link into Cloudflare Stream", async () => {
    const stub = createFetchStub(() =>
      envelope({
        uid: "copied-video-1",
        readyToStream: false,
        requireSignedURLs: true,
        status: {
          state: "downloading",
          pctComplete: "0",
        },
        meta: {
          name: "episode.mp4",
          title: "Episode 1",
          workspaceId: "ws-1",
        },
      })
    );
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    const copied = await client.copyVideoFromUrl({
      url: "https://cdn.example.com/episode.mp4?token=abc",
      creator: "user-1",
      requireSignedURLs: true,
      meta: {
        name: "episode.mp4",
        title: "Episode 1",
        workspaceId: "ws-1",
      },
    });

    assert.equal(copied.uid, "copied-video-1");
    assert.equal(copied.statusState, "downloading");
    assert.equal(copied.readyToStream, false);
    assert.equal(copied.requireSignedURLs, true);
    assert.equal(copied.meta.title, "Episode 1");

    assert.equal(stub.requests.length, 1);
    const request = stub.requests[0];
    assert.ok(request);
    assert.equal(request.method, "POST");
    assert.equal(
      request.url,
      "https://api.cloudflare.com/client/v4/accounts/account-123/stream/copy"
    );
    assert.equal(request.authorization, "Bearer test-token");
    assert.ok(request.body);
    assert.deepEqual(JSON.parse(request.body), {
      url: "https://cdn.example.com/episode.mp4?token=abc",
      meta: {
        name: "episode.mp4",
        title: "Episode 1",
        workspaceId: "ws-1",
      },
      creator: "user-1",
      requireSignedURLs: true,
    });
  });

  it("throws a typed error when the stream copy request fails", async () => {
    const stub = createFetchStub(() =>
      envelope(null, 422, false)
    );
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    await assert.rejects(
      () => client.copyVideoFromUrl({ url: "https://cdn.example.com/private.mp4" }),
      CloudflareStreamApiError
    );
  });

  it("throws a typed error when Cloudflare rejects the request", async () => {
    const stub = createFetchStub(() => envelope(null, 403, false));
    const client = new CloudflareStreamClient({
      accountId: "account-123",
      apiToken: "test-token",
      fetchImpl: stub.fetchImpl,
    });

    await assert.rejects(
      () => client.createDirectUpload({ maxDurationSeconds: 60 }),
      CloudflareStreamApiError
    );
  });
});
