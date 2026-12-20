import "server-only";
import { MediaKind } from "@prisma/client";

/**
 * Audio formats accepted by the upload flow. Files are sent directly from the
 * browser to Cloudflare Stream and only metadata is written to the database.
 */
export const AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "audio/aac",
] as const;

export const VIDEO_MIME_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
] as const;

export const UPLOAD_MIME_TYPES = [
  ...AUDIO_MIME_TYPES,
  ...VIDEO_MIME_TYPES,
] as const;

export type AudioMimeType = (typeof AUDIO_MIME_TYPES)[number];
export type VideoMimeType = (typeof VIDEO_MIME_TYPES)[number];
export type UploadMimeType = (typeof UPLOAD_MIME_TYPES)[number];

export function isAudioMimeType(value: string): value is AudioMimeType {
  return (AUDIO_MIME_TYPES as readonly string[]).includes(value);
}

export function isVideoMimeType(value: string): value is VideoMimeType {
  return (VIDEO_MIME_TYPES as readonly string[]).includes(value);
}

export function isSupportedUploadMimeType(
  value: string
): value is UploadMimeType {
  return (UPLOAD_MIME_TYPES as readonly string[]).includes(value);
}

/**
 * Reduce a user-supplied name to something safe for provider metadata and
 * titles. Path separators, control characters, and traversal segments are
 * removed rather than escaped so the result stays readable.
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

export function mediaKindForUploadMimeType(
  mimeType: UploadMimeType
): MediaKind {
  if (isAudioMimeType(mimeType)) {
    return MediaKind.SOURCE_AUDIO;
  }
  if (isVideoMimeType(mimeType)) {
    return MediaKind.SOURCE_VIDEO;
  }

  const unreachable: never = mimeType;
  return unreachable;
}
