import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildStorageKey,
  isAudioMimeType,
  mediaKindForMimeType,
  sanitizeFileName,
} from "../../src/lib/storage/upload-policy";

describe("upload policy", () => {
  describe("sanitizeFileName", () => {
    it("drops directory traversal segments", () => {
      assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
      assert.equal(sanitizeFileName("..\\..\\windows\\system32\\cmd.exe"), "cmd.exe");
      assert.equal(sanitizeFileName("/var/tmp/episode.mp3"), "episode.mp3");
    });

    it("removes control characters and reserved symbols", () => {
      assert.equal(sanitizeFileName("bad\u0000name.mp3"), "badname.mp3");
      assert.equal(sanitizeFileName('a<b>c:d"e|f?g*h.mp3'), "abcdefgh.mp3");
    });

    it("collapses dot runs so the key cannot contain a traversal pair", () => {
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
      assert.equal(sanitizeFileName("Episode 12 - Final.mp3"), "Episode 12 - Final.mp3");
    });
  });

  describe("buildStorageKey", () => {
    it("scopes the key to the workspace", () => {
      const key = buildStorageKey({
        workspaceId: "ws_alpha",
        assetId: "upload_1",
        fileName: "episode.mp3",
      });
      assert.equal(key, "raw/ws_alpha/upload_1/episode.mp3");
    });

    it("cannot escape its workspace prefix through the file name", () => {
      const key = buildStorageKey({
        workspaceId: "ws_alpha",
        assetId: "upload_1",
        fileName: "../../ws_beta/steal.mp3",
      });
      assert.equal(key, "raw/ws_alpha/upload_1/steal.mp3");
      assert.ok(key.startsWith("raw/ws_alpha/"));
    });
  });

  describe("audio MIME handling", () => {
    it("accepts the four supported audio types", () => {
      for (const type of [
        "audio/mpeg",
        "audio/wav",
        "audio/mp4",
        "audio/aac",
      ]) {
        assert.equal(isAudioMimeType(type), true, type);
      }
    });

    it("rejects video, documents, and unknown types", () => {
      for (const type of [
        "video/mp4",
        "application/pdf",
        "text/plain",
        "audio/ogg",
        "",
      ]) {
        assert.equal(isAudioMimeType(type), false, type);
      }
    });

    it("maps every audio type to SOURCE_AUDIO", () => {
      assert.equal(mediaKindForMimeType("audio/mpeg"), "SOURCE_AUDIO");
      assert.equal(mediaKindForMimeType("audio/wav"), "SOURCE_AUDIO");
      assert.equal(mediaKindForMimeType("audio/mp4"), "SOURCE_AUDIO");
      assert.equal(mediaKindForMimeType("audio/aac"), "SOURCE_AUDIO");
    });
  });
});
