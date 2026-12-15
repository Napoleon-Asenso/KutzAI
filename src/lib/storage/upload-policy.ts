import "server-only";
import { MediaKind } from "@prisma/client";

/**
 * Audio formats that may be stored through the ObjectStorage boundary. Video
 * still goes to the fluxAi YouTube channel, which keeps the existing upload
 * path working while audio moves to private object storage.
 */
export const AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "audio/aac",
] as const;

export type AudioMimeType = (typeof AUDIO_MIME_TYPES)[number];

export function isAudioMimeType(value: string): value is AudioMimeType {
  return (AUDIO_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Presigned uploads are scoped to a workspace by key prefix, so two tenants can
 * never collide and a leaked key is obvious in the storage console.
 */
export function buildStorageKey(input: {
  workspaceId: string;
  assetId: string;
  fileName: string;
}): string {
  return `raw/${input.workspaceId}/${input.assetId}/${sanitizeFileName(
    input.fileName
  )}`;
}

/**
 * Reduce a user-supplied name to something safe for an object key. Path
 * separators, control characters, and traversal segments are removed rather
 * than escaped so the result is readable in the storage console.
 */
export function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .trim();

  if (!cleaned) {
    return "upload";
  }

  if (cleaned.length <= 120) {
    return cleaned;
  }

  const dotIndex = cleaned.lastIndexOf(".");
  if (dotIndex <= 0) {
    return cleaned.slice(0, 120);
  }

  const extension = cleaned.slice(dotIndex, dotIndex + 12);
  return cleaned.slice(0, 120 - extension.length) + extension;
}

export function mediaKindForMimeType(mimeType: AudioMimeType): MediaKind {
  // Exhaustive on the audio union: every allowed audio type is a source audio
  // asset. Documents get their own policy when that flow is built.
  switch (mimeType) {
    case "audio/mpeg":
    case "audio/wav":
    case "audio/mp4":
    case "audio/aac":
      return MediaKind.SOURCE_AUDIO;
    default: {
      const unreachable: never = mimeType;
      return unreachable;
    }
  }
}
