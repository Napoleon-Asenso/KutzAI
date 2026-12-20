import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LINK_URL_MAX_LENGTH,
  isBlockedIpAddress,
  parseMediaLink,
  validateLinkHostResolution,
} from "../../src/lib/uploads/media-link";

describe("media link parsing", () => {
  it("classifies direct video links and derives a title from the file name", () => {
    const cases = [
      ["https://cdn.example.com/videos/Episode%201.MP4?token=abc", "video/mp4"],
      ["https://cdn.example.com/videos/b-roll.mov", "video/quicktime"],
      ["https://cdn.example.com/videos/teaser.webm", "video/webm"],
    ] as const;

    for (const [url, mimeType] of cases) {
      const result = parseMediaLink(url);
      assert.equal(result.ok, true, url);
      if (!result.ok) {
        continue;
      }
      assert.equal(result.link.kind, "video");
      assert.equal(result.link.mimeType, mimeType);
      assert.equal(result.link.hostname, "cdn.example.com");
      assert.equal(result.link.url, url);
    }

    const decoded = parseMediaLink(
      "https://cdn.example.com/videos/Episode%201.MP4?token=abc"
    );
    assert.equal(decoded.ok, true);
    if (decoded.ok) {
      assert.equal(decoded.link.fileName, "Episode 1.MP4");
      assert.equal(decoded.link.suggestedTitle, "Episode 1");
    }
  });

  it("classifies direct audio links", () => {
    const cases = [
      ["https://cdn.example.com/audio/episode.mp3", "audio/mpeg"],
      ["https://cdn.example.com/audio/interview.wav", "audio/wav"],
      ["https://cdn.example.com/audio/notes.m4a", "audio/mp4"],
      ["https://cdn.example.com/audio/voice.aac", "audio/aac"],
    ] as const;

    for (const [url, mimeType] of cases) {
      const result = parseMediaLink(url);
      assert.equal(result.ok, true, url);
      if (!result.ok) {
        continue;
      }
      assert.equal(result.link.kind, "audio");
      assert.equal(result.link.mimeType, mimeType);
    }
  });

  it("accepts extensionless CDN links and lets the caller choose audio", () => {
    const video = parseMediaLink("https://media.example.com/assets/abc123");
    assert.equal(video.ok, true);
    if (video.ok) {
      assert.equal(video.link.kind, "video");
      assert.equal(video.link.mimeType, "video/mp4");
      assert.equal(video.link.fileName, "abc123");
      assert.equal(video.link.suggestedTitle, "abc123");
    }

    const audio = parseMediaLink(
      "https://media.example.com/assets/abc123",
      "audio"
    );
    assert.equal(audio.ok, true);
    if (audio.ok) {
      assert.equal(audio.link.kind, "audio");
      assert.equal(audio.link.mimeType, "audio/mpeg");
    }
  });

  it("keeps hostnames intact as titles for extensionless root links", () => {
    const result = parseMediaLink("https://media.example.com/");
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.link.fileName, "media.example.com");
      assert.equal(result.link.suggestedTitle, "media.example.com");
    }
  });

  it("rejects malformed, non-http, oversized, and credential-bearing URLs", () => {
    const invalid = [
      "",
      "   ",
      "not a url",
      "ftp://media.example.com/video.mp4",
      "javascript:alert(1)",
      "https://user:secret@media.example.com/video.mp4",
      `https://media.example.com/${"a".repeat(LINK_URL_MAX_LENGTH)}.mp4`,
      "https://media.example.com/video.mp4\nnext",
    ];

    for (const url of invalid) {
      const result = parseMediaLink(url);
      assert.equal(result.ok, false, url);
      if (result.ok) {
        continue;
      }
      assert.equal(result.code, "INVALID_LINK_URL", url);
    }
  });

  it("rejects local, private, link-local, metadata, and mapped hosts", () => {
    const blocked = [
      "http://localhost/video.mp4",
      "http://sub.localhost/video.mp4",
      "http://intranet/video.mp4",
      "http://printer.local/video.mp4",
      "http://db.internal/video.mp4",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://127.0.0.1/video.mp4",
      "http://10.0.0.8/video.mp4",
      "http://172.16.0.1/video.mp4",
      "http://192.168.1.20/video.mp4",
      "http://169.254.169.254/latest/meta-data",
      "http://100.64.0.1/video.mp4",
      "http://198.18.0.1/video.mp4",
      "http://0.0.0.0/video.mp4",
      "http://2130706433/video.mp4",
      "http://[::1]/video.mp4",
      "http://[::]/video.mp4",
      "http://[fe80::1]/video.mp4",
      "http://[fc00::1]/video.mp4",
      "http://[::ffff:127.0.0.1]/video.mp4",
    ];

    for (const url of blocked) {
      const result = parseMediaLink(url);
      assert.equal(result.ok, false, url);
      if (result.ok) {
        continue;
      }
      assert.equal(result.code, "UNSAFE_LINK_URL", url);
    }
  });

  it("accepts public IP literals", () => {
    const ipv4 = parseMediaLink("https://93.184.216.34/video.mp4");
    assert.equal(ipv4.ok, true);
    if (ipv4.ok) {
      assert.equal(ipv4.link.hostname, "93.184.216.34");
    }

    const ipv6 = parseMediaLink(
      "https://[2001:4860:4860::8888]/video.mp4"
    );
    assert.equal(ipv6.ok, true);
    if (ipv6.ok) {
      assert.equal(ipv6.link.hostname, "2001:4860:4860::8888");
    }
  });

  it("accepts public social media page links from any account", () => {
    const cases = [
      "https://www.youtube.com/watch?v=abc123",
      "https://youtu.be/abc123",
      "https://www.youtube.com/shorts/abc123",
      "https://www.tiktok.com/@creator/video/123456",
      "https://vm.tiktok.com/ZMabc123/",
      "https://www.instagram.com/reel/abc123/",
      "https://www.facebook.com/watch/?v=123",
      "https://twitter.com/user/status/123",
      "https://x.com/user/status/123",
      "https://www.linkedin.com/posts/activity-123",
    ];

    for (const url of cases) {
      const result = parseMediaLink(url);
      assert.equal(result.ok, true, url);
      if (!result.ok) {
        continue;
      }
      assert.equal(result.link.kind, "video", url);
      assert.equal(result.link.mimeType, "video/mp4", url);
    }
  });

  it("rejects generic webpage links", () => {
    const result = parseMediaLink("https://blog.example.com/posts/episode.html");
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.code, "UNSUPPORTED_LINK_PAGE");
    assert.equal(result.platform, undefined);
  });

  it("rejects unsupported file types", () => {
    for (const extension of ["pdf", "jpg", "zip", "m3u8", "exe", "flac"]) {
      const result = parseMediaLink(
        `https://cdn.example.com/files/source.${extension}`
      );
      assert.equal(result.ok, false, extension);
      if (result.ok) {
        continue;
      }
      assert.equal(result.code, "UNSUPPORTED_LINK_TYPE", extension);
    }
  });

  it("recognizes public and blocked IP address literals", () => {
    assert.equal(isBlockedIpAddress("127.0.0.1"), true);
    assert.equal(isBlockedIpAddress("10.1.2.3"), true);
    assert.equal(isBlockedIpAddress("::1"), true);
    assert.equal(isBlockedIpAddress("::ffff:7f00:1"), true);
    assert.equal(isBlockedIpAddress("::ffff:127.0.0.1"), true);
    assert.equal(isBlockedIpAddress("fe80::1"), true);
    assert.equal(isBlockedIpAddress("8.8.8.8"), false);
    assert.equal(isBlockedIpAddress("2001:4860:4860::8888"), false);
    assert.equal(isBlockedIpAddress("not-an-ip"), true);
  });
});

describe("media link host resolution", () => {
  it("accepts a host that resolves only to public addresses", async () => {
    const result = await validateLinkHostResolution(
      "cdn.example.com",
      async () => ["93.184.216.34", "2001:4860:4860::8888"]
    );
    assert.deepEqual(result, { ok: true });
  });

  it("blocks a host when any resolved address is private", async () => {
    const result = await validateLinkHostResolution(
      "cdn.example.com",
      async () => ["93.184.216.34", "10.0.0.4"]
    );
    assert.deepEqual(result, { ok: false, reason: "blocked" });
  });

  it("blocks mapped private addresses returned by DNS", async () => {
    const result = await validateLinkHostResolution(
      "cdn.example.com",
      async () => ["::ffff:127.0.0.1"]
    );
    assert.deepEqual(result, { ok: false, reason: "blocked" });
  });

  it("fails closed when DNS fails or returns no addresses", async () => {
    const failed = await validateLinkHostResolution(
      "cdn.example.com",
      async () => {
        throw new Error("ENOTFOUND");
      }
    );
    assert.deepEqual(failed, { ok: false, reason: "unresolved" });

    const empty = await validateLinkHostResolution(
      "cdn.example.com",
      async () => []
    );
    assert.deepEqual(empty, { ok: false, reason: "unresolved" });
  });

  it("does not call DNS for IP literals or blocked hostnames", async () => {
    let calls = 0;
    const resolver = async () => {
      calls += 1;
      return ["93.184.216.34"];
    };

    assert.deepEqual(
      await validateLinkHostResolution("93.184.216.34", resolver),
      { ok: true }
    );
    assert.deepEqual(
      await validateLinkHostResolution("127.0.0.1", resolver),
      { ok: false, reason: "blocked" }
    );
    assert.deepEqual(
      await validateLinkHostResolution("service.local", resolver),
      { ok: false, reason: "blocked" }
    );
    assert.equal(calls, 0);
  });
});
