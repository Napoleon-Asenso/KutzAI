import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export const LINK_URL_MAX_LENGTH = 2048;

export type LinkMediaType = "video" | "audio";

export interface ParsedMediaLink {
  url: string;
  hostname: string;
  kind: LinkMediaType;
  mimeType: string;
  fileName: string;
  suggestedTitle: string;
}

export type MediaLinkErrorCode =
  | "INVALID_LINK_URL"
  | "UNSAFE_LINK_URL"
  | "LINK_HOST_UNRESOLVED"
  | "UNSUPPORTED_LINK_PAGE"
  | "UNSUPPORTED_LINK_TYPE";

export type MediaLinkParseResult =
  | { ok: true; link: ParsedMediaLink }
  | { ok: false; code: MediaLinkErrorCode; platform?: string };

export type HostAddressResolver = (
  hostname: string
) => Promise<readonly string[]>;

export type LinkHostResolution =
  | { ok: true }
  | { ok: false; reason: "blocked" | "unresolved" };

const MEDIA_BY_EXTENSION: Record<
  string,
  { kind: LinkMediaType; mimeType: string }
> = {
  mp4: { kind: "video", mimeType: "video/mp4" },
  mov: { kind: "video", mimeType: "video/quicktime" },
  webm: { kind: "video", mimeType: "video/webm" },
  mp3: { kind: "audio", mimeType: "audio/mpeg" },
  wav: { kind: "audio", mimeType: "audio/wav" },
  m4a: { kind: "audio", mimeType: "audio/mp4" },
  aac: { kind: "audio", mimeType: "audio/aac" },
};

const PAGE_EXTENSIONS = new Set([
  "html",
  "htm",
  "php",
  "asp",
  "aspx",
  "jsp",
  "cfm",
  "shtml",
]);

const UNSUPPORTED_EXTENSIONS = new Set([
  "pdf",
  "doc",
  "docx",
  "txt",
  "md",
  "rtf",
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "svg",
  "bmp",
  "heic",
  "zip",
  "rar",
  "7z",
  "gz",
  "tar",
  "exe",
  "dll",
  "bat",
  "cmd",
  "msi",
  "sh",
  "js",
  "mjs",
  "cjs",
  "css",
  "json",
  "xml",
  "csv",
  "m3u8",
  "mpd",
  "ts",
  "m2ts",
  "m4v",
  "ogg",
  "flac",
  "opus",
  "wma",
  "aiff",
]);

const PLATFORM_HOSTS: ReadonlyArray<{
  platform: string;
  domains: readonly string[];
}> = [
  {
    platform: "YouTube",
    domains: ["youtube.com", "youtu.be", "youtube-nocookie.com"],
  },
  { platform: "TikTok", domains: ["tiktok.com"] },
  { platform: "Instagram", domains: ["instagram.com", "instagr.am"] },
  { platform: "Facebook", domains: ["facebook.com", "fb.watch"] },
  { platform: "X", domains: ["twitter.com", "x.com"] },
  { platform: "Vimeo", domains: ["vimeo.com"] },
  { platform: "Twitch", domains: ["twitch.tv"] },
  { platform: "LinkedIn", domains: ["linkedin.com"] },
  { platform: "Reddit", domains: ["reddit.com", "redd.it"] },
];

const BLOCKED_IPV4 = new BlockList();
const BLOCKED_IPV4_CIDRS: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
for (const [network, prefix] of BLOCKED_IPV4_CIDRS) {
  BLOCKED_IPV4.addSubnet(network, prefix, "ipv4");
}

const BLOCKED_IPV6 = new BlockList();
const BLOCKED_IPV6_CIDRS: ReadonlyArray<readonly [string, number]> = [
  // Unspecified, loopback, and deprecated IPv4-compatible addresses.
  ["::", 96],
  // IPv4-mapped addresses (::ffff:0:0/96).
  ["::ffff:0:0", 96],
  // NAT64 well-known prefix.
  ["64:ff9b::", 96],
  // Discard-only and documentation ranges.
  ["100::", 64],
  ["2001:db8::", 32],
  // Unique local, link local, deprecated site local, and multicast.
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
];
for (const [network, prefix] of BLOCKED_IPV6_CIDRS) {
  BLOCKED_IPV6.addSubnet(network, prefix, "ipv6");
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // Keep the raw path segment when it contains malformed percent escapes.
    return value;
  }
}

function normalizeHostname(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
}

export function isBlockedIpAddress(address: string): boolean {
  const withoutZone = address.split("%")[0] ?? address;
  const version = isIP(withoutZone);
  if (version === 4) {
    return BLOCKED_IPV4.check(withoutZone, "ipv4");
  }
  if (version === 6) {
    return BLOCKED_IPV6.check(withoutZone, "ipv6");
  }
  // Anything that is not a parseable IP cannot be verified as public.
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHostname(hostname);
  if (!host || host.includes("%")) {
    return true;
  }
  if (host === "localhost" || host.endsWith(".localhost")) {
    return true;
  }
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa") ||
    host === "metadata.google.internal"
  ) {
    return true;
  }

  const version = isIP(host);
  if (version === 4 || version === 6) {
    return isBlockedIpAddress(host);
  }

  // Public CDN hosts are fully qualified; single-label hosts are internal.
  return !host.includes(".");
}

function hostMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function detectPlatform(hostname: string): string | null {
  const host = normalizeHostname(hostname);
  for (const entry of PLATFORM_HOSTS) {
    if (entry.domains.some((domain) => hostMatches(host, domain))) {
      return entry.platform;
    }
  }
  return null;
}

function extractExtension(pathname: string): string | null {
  const trimmed = pathname.replace(/\/+$/, "");
  const segment = trimmed.split("/").pop() ?? "";
  const dotIndex = segment.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === segment.length - 1) {
    return null;
  }
  return safeDecode(segment.slice(dotIndex + 1)).toLowerCase();
}

function extractFileName(url: URL): string {
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  const decoded = last
    ? safeDecode(last).replace(/[\\/]/g, "_").trim()
    : "";
  const fallback = normalizeHostname(url.hostname) || "media";
  return (decoded || fallback).slice(0, 200);
}

function deriveTitle(fileName: string, hostname: string): string {
  const dotIndex = fileName.lastIndexOf(".");
  const extension =
    dotIndex > 0 && dotIndex < fileName.length - 1
      ? fileName.slice(dotIndex + 1).toLowerCase()
      : "";
  const stem =
    extension && Object.hasOwn(MEDIA_BY_EXTENSION, extension)
      ? fileName.slice(0, dotIndex)
      : fileName;
  const cleaned = stem.trim();
  return (cleaned || normalizeHostname(hostname) || "Linked media").slice(
    0,
    200
  );
}

/**
 * Validate a user-supplied media link before Cloudflare Stream fetches it.
 * Direct media extensions determine the media kind and MIME type. Public
 * social media links (YouTube, TikTok, Instagram, Facebook, X, LinkedIn, etc.)
 * are permitted and passed to Cloudflare Stream for fetching. Extensionless
 * CDN links are allowed and default to video unless the caller supplies a
 * media type.
 */
export function parseMediaLink(
  rawUrl: string,
  mediaType?: LinkMediaType
): MediaLinkParseResult {
  const trimmed = rawUrl.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > LINK_URL_MAX_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return { ok: false, code: "INVALID_LINK_URL" };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, code: "INVALID_LINK_URL" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, code: "INVALID_LINK_URL" };
  }
  if (url.username || url.password) {
    return { ok: false, code: "INVALID_LINK_URL" };
  }
  if (!url.hostname || isBlockedHostname(url.hostname)) {
    return { ok: false, code: "UNSAFE_LINK_URL" };
  }

  const extension = extractExtension(url.pathname);
  const fileName = extractFileName(url);
  const suggestedTitle = deriveTitle(fileName, url.hostname);

  if (extension) {
    const supported = MEDIA_BY_EXTENSION[extension];
    if (supported) {
      return {
        ok: true,
        link: {
          url: url.toString(),
          hostname: normalizeHostname(url.hostname),
          kind: supported.kind,
          mimeType: supported.mimeType,
          fileName,
          suggestedTitle,
        },
      };
    }

    // Public social media page URLs are permitted; Cloudflare Stream fetches
    // the media directly. Only non-platform page URLs are rejected.
    if (PAGE_EXTENSIONS.has(extension) && !detectPlatform(url.hostname)) {
      return {
        ok: false,
        code: "UNSUPPORTED_LINK_PAGE",
      };
    }
  }

  // Public social media links are permitted without OAuth. Cloudflare Stream
  // performs the actual fetch; private/login-gated links will be rejected by
  // the provider.
  const platform = detectPlatform(url.hostname);

  if (extension && UNSUPPORTED_EXTENSIONS.has(extension) && !platform) {
    return { ok: false, code: "UNSUPPORTED_LINK_TYPE" };
  }

  const kind = mediaType ?? "video";
  return {
    ok: true,
    link: {
      url: url.toString(),
      hostname: normalizeHostname(url.hostname),
      kind,
      mimeType: kind === "audio" ? "audio/mpeg" : "video/mp4",
      fileName,
      suggestedTitle,
    },
  };
}

/**
 * Resolve a link hostname and fail closed when any address is private,
 * loopback, link-local, or reserved. The caller-to-Cloudflare handoff means
 * Cloudflare performs the actual fetch; this check rejects unsafe targets
 * before the link ever leaves the server.
 */
export async function validateLinkHostResolution(
  hostname: string,
  resolveHost?: HostAddressResolver
): Promise<LinkHostResolution> {
  const host = normalizeHostname(hostname);
  if (isBlockedHostname(host)) {
    return { ok: false, reason: "blocked" };
  }

  const version = isIP(host);
  if (version === 4 || version === 6) {
    return { ok: true };
  }

  let addresses: readonly string[];
  try {
    addresses = resolveHost
      ? await resolveHost(host)
      : (await lookup(host, { all: true, verbatim: true })).map(
          (entry) => entry.address
        );
  } catch {
    return { ok: false, reason: "unresolved" };
  }

  if (addresses.length === 0) {
    return { ok: false, reason: "unresolved" };
  }
  if (addresses.some((address) => isBlockedIpAddress(address))) {
    return { ok: false, reason: "blocked" };
  }
  return { ok: true };
}
