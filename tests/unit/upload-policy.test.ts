import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAudioMimeType,
  isSupportedUploadMimeType,
  isVideoMimeType,
  mediaKindForUploadMimeType,
  sanitizeFileName,
} from "../../src/lib/storage/upload-policy";
import { MAX_DIRECT_UPLOAD_BYTES } from "../../src/lib/storage/upload-limits";

describe("upload policy", () => {
  describe("sanitizeFileName", () => {
    it("drops directory traversal segments", () => {
      assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
      assert.equal(
        sanitizeFileName("..\\..\\windows\\system32\\cmd.exe"),
        "cmd.exe"
      );
      assert.equal(sanitizeFileName("/var/tmp/episode.mp3"), "episode.mp3");
    });

    it("removes control characters and reserved symbols", () => {
      assert.equal(sanitizeFileName("bad\u0000name.mp3"), "badname.mp3");
      assert.equal(
        sanitizeFileName('a<b>c:d"e|f?g*h.mp3'),
        "abcdefgh.mp3"
      );
    });

    it("collapses dot runs so the name cannot contain a traversal pair", () => {
      assert.equal(sanitizeFileName("episode...mp3"), "episode.mp3");
    });

    it("falls back to a safe name when nothing survives", () => {
      assert.equal(sanitizeFileName(""), "upload");
      assert.equal(sanitizeFileName("..."), "upload");
      assert.equal(sanitizeFileName("/"), "upload");
    });

    it("truncates long names but keeps the extension", () => {
      const longName = `${"a".repeat(200)}.mp3`;
      const result = sanitizeFileName(longName);
      assert.equal(result.length, 120);
      assert.ok(result.endsWith(".mp3"));
    });

    it("leaves normal names untouched", () => {
      assert.equal(
        sanitizeFileName("Episode 12 - Final.mp3"),
        "Episode 12 - Final.mp3"
      );
    });
  });

  describe("MIME handling", () => {
    it("accepts the four supported audio types", () => {
      for (const type of [
        "audio/mpeg",
        "audio/wav",
        "audio/mp4",
        "audio/aac",
      ]) {
        assert.equal(isAudioMimeType(type), true, type);
        assert.equal(isSupportedUploadMimeType(type), true, type);
      }
    });

    it("accepts the three supported video types", () => {
      for (const type of ["video/mp4", "video/quicktime", "video/webm"]) {
        assert.equal(isVideoMimeType(type), true, type);
        assert.equal(isSupportedUploadMimeType(type), true, type);
      }
    });

    it("rejects documents and unknown types", () => {
      for (const type of [
        "application/pdf",
        "text/plain",
        "audio/ogg",
        "video/x-matroska",
        "",
      ]) {
        assert.equal(isSupportedUploadMimeType(type), false, type);
      }
    });

    it("maps audio to SOURCE_AUDIO and video to SOURCE_VIDEO", () => {
      assert.equal(mediaKindForUploadMimeType("audio/mpeg"), "SOURCE_AUDIO");
      assert.equal(mediaKindForUploadMimeType("audio/wav"), "SOURCE_AUDIO");
      assert.equal(mediaKindForUploadMimeType("audio/mp4"), "SOURCE_AUDIO");
      assert.equal(mediaKindForUploadMimeType("audio/aac"), "SOURCE_AUDIO");
      assert.equal(mediaKindForUploadMimeType("video/mp4"), "SOURCE_VIDEO");
      assert.equal(
        mediaKindForUploadMimeType("video/quicktime"),
        "SOURCE_VIDEO"
      );
      assert.equal(mediaKindForUploadMimeType("video/webm"), "SOURCE_VIDEO");
    });
  });

  it("keeps the Cloudflare basic direct upload cap at 200 MB", () => {
    assert.equal(MAX_DIRECT_UPLOAD_BYTES, 200 * 1024 * 1024);
  });
});
