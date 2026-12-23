import { createReadStream, statSync, unlinkSync } from "node:fs";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { prisma } from "@/lib/db/prisma";
import {
  MediaStatus,
  ProjectStatus,
  SourceType,
  MediaKind,
} from "@prisma/client";
import { logEvent, createCorrelationId } from "@/lib/logger";

const execFileAsync = promisify(execFile);

const RAW_MEDIA_PURGE_HOURS = 24;
const R2_STORAGE_PROVIDER = "r2";

interface IngestInput {
  url: string;
  assetId: string;
  projectId: string;
  mimeType: string;
  kind: "video" | "audio";
}

const SOCIAL_PLATFORMS = new Set([
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "tiktok.com",
  "instagram.com",
  "instagr.am",
  "facebook.com",
  "web.facebook.com",
  "fb.watch",
  "twitter.com",
  "x.com",
  "vimeo.com",
  "twitch.tv",
  "linkedin.com",
  "reddit.com",
  "redd.it",
]);

function isSocialMediaUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (SOCIAL_PLATFORMS.has(hostname)) {
      return true;
    }
    // Catch subdomains like web.facebook.com, m.facebook.com, etc.
    return hostname.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

const DIRECT_MEDIA_EXTENSIONS = new Set([
  "mp4", "mov", "webm", "mp3", "wav", "m4a", "aac",
]);

function hasDirectMediaExtension(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const lastSegment = pathname.split("/").pop() ?? "";
    const dotIndex = lastSegment.lastIndexOf(".");
    if (dotIndex <= 0 || dotIndex === lastSegment.length - 1) {
      return false;
    }
    return DIRECT_MEDIA_EXTENSIONS.has(lastSegment.slice(dotIndex + 1));
  } catch {
    return false;
  }
}

function getR2Client() {
  const env = process.env;
  const missing = [
    ["CLOUDFLARE_R2_ACCESS_KEY_ID", env.CLOUDFLARE_R2_ACCESS_KEY_ID],
    ["CLOUDFLARE_R2_SECRET_ACCESS_KEY", env.CLOUDFLARE_R2_SECRET_ACCESS_KEY],
    ["CLOUDFLARE_R2_BUCKET_NAME", env.CLOUDFLARE_R2_BUCKET_NAME],
    ["CLOUDFLARE_R2_ENDPOINT", env.CLOUDFLARE_R2_ENDPOINT],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new Error(
      `Cloudflare R2 is not configured. Missing: ${missing.join(", ")}.`
    );
  }

  return new S3Client({
    endpoint: env.CLOUDFLARE_R2_ENDPOINT!,
    region: "auto",
    credentials: {
      accessKeyId: env.CLOUDFLARE_R2_ACCESS_KEY_ID!,
      secretAccessKey: env.CLOUDFLARE_R2_SECRET_ACCESS_KEY!,
    },
    forcePathStyle: true,
  });
}

function buildR2Key(
  workspaceId: string,
  projectId: string,
  fileName: string
): string {
  const extension = fileName.includes(".")
    ? `.${fileName.split(".").pop()?.toLowerCase() ?? "mp4"}`
    : ".mp4";
  const safeName = fileName
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  const cuid = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `media/${workspaceId}/${projectId}/${safeName}-${cuid}${extension}`;
}

async function downloadToBuffer(url: string): Promise<{
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
  }

  const contentType = response.headers.get("Content-Type") ?? "";
  const primaryType = contentType.split(";")[0].trim().toLowerCase();

  // Direct media URLs must return video/* or audio/*. HTML pages or other
  // non-media responses must fail cleanly instead of being saved as media.
  if (
    !primaryType.startsWith("video/") &&
    !primaryType.startsWith("audio/") &&
    !primaryType.startsWith("application/octet-stream")
  ) {
    throw new Error(
      `Direct media URL returned non-media Content-Type: ${contentType}. ` +
        "Only direct video/audio file URLs are supported. " +
        "For social media pages (YouTube, TikTok, Facebook, etc.), ensure the URL points to a playable media file."
    );
  }

  const bytes = await response.arrayBuffer();
  return {
    buffer: Buffer.from(bytes),
    mimeType: primaryType,
    fileName: new URL(url).pathname.split("/").pop() ?? "download",
  };
}

async function downloadSocialMedia(url: string): Promise<{
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}> {
  const tempDir = tmpdir();
  const tempFile = join(tempDir, `fluxai-ingest-${Date.now()}.%(ext)s`);

  // Run yt-dlp to download to a temp file
  await execFileAsync(
    "yt-dlp",
    [
      url,
      "-o",
      tempFile,
      "--no-playlist",
      "--format",
      "best[ext=mp4]/best",
      "--write-info-json",
      "--print",
      "filename",
      "--print",
      "ext",
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );

  // Find the downloaded file (yt-dlp replaces %(ext)s with actual extension)
  const fs = await import("node:fs/promises");
  const entries = await fs.readdir(tempDir);
  const downloaded = entries.find((e) =>
    e.startsWith(`fluxai-ingest-${Date.now()}`)
  );

  if (!downloaded) {
    throw new Error("yt-dlp did not produce an output file");
  }

  const filePath = join(tempDir, downloaded);
  const stat = statSync(filePath);
  const buffer = createReadStream(filePath); // We'll stream instead of reading all into memory

  // Read the file into a buffer for simplicity (files are expected to be < 2GB)
  const fileBuffer = Buffer.alloc(stat.size);
  const fd = await fs.open(filePath, "r");
  await fd.read(fileBuffer, 0, stat.size, 0);
  await fd.close();
  unlinkSync(filePath);

  // Clean up any sidecar files
  for (const e of entries) {
    if (e.startsWith(`fluxai-ingest-${Date.now()}`)) {
      try {
        unlinkSync(join(tempDir, e));
      } catch {
        // ignore
      }
    }
  }

  const ext = downloaded.split(".").pop()?.toLowerCase() ?? "mp4";
  const mimeType =
    ext === "mp4" ? "video/mp4" : ext === "webm" ? "video/webm" : "video/mp4";

  return {
    buffer: fileBuffer,
    fileName: `downloaded.${ext}`,
    mimeType,
  };
}

async function uploadToR2(
  client: S3Client,
  bucket: string,
  r2Key: string,
  buffer: Buffer,
  mimeType: string
): Promise<void> {
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: r2Key,
      Body: buffer,
      ContentType: mimeType,
    })
  );
}

export async function handleIngestUrl(job: {
  id: string;
  workspaceId: string;
  projectId: string;
  input: IngestInput;
}): Promise<void> {
  const correlationId = createCorrelationId();
  const { url, assetId, projectId, mimeType, kind } = job.input;
  const workspaceId = job.workspaceId;

  logEvent("info", "Starting INGEST_URL job", {
    correlationId,
    jobId: job.id,
    workspaceId,
    projectId,
    assetId,
    url,
    kind,
    action: "ingest-url",
  });

  try {
    // Mark project as ingesting
    await prisma.project.update({
      where: { id: projectId, workspaceId },
      data: { status: ProjectStatus.INGESTING, processingStartedAt: new Date() },
    });

    const isSocial = isSocialMediaUrl(url);
    const hasDirectExt = hasDirectMediaExtension(url);
    let fileBuffer: Buffer;
    let fileName: string;
    let detectedMimeType: string;

    if (isSocial) {
      logEvent("info", "Downloading social media via yt-dlp", {
        correlationId,
        jobId: job.id,
        url,
        action: "ingest-url",
      });
      const result = await downloadSocialMedia(url);
      fileBuffer = result.buffer;
      fileName = result.fileName;
      detectedMimeType = result.mimeType;
    } else if (hasDirectExt) {
      logEvent("info", "Downloading direct media URL", {
        correlationId,
        jobId: job.id,
        url,
        action: "ingest-url",
      });
      const result = await downloadToBuffer(url);
      fileBuffer = result.buffer;
      fileName = result.fileName;
      detectedMimeType = result.mimeType;
    } else {
      // Not a recognized social platform and not a direct media file URL.
      // This is likely a social media webpage URL that wasn't caught, or
      // an unsupported link type.
      throw new Error(
        `Unsupported link type. Direct media file URLs (MP4, MOV, WebM, MP3, WAV, M4A, AAC) and public social media page URLs (YouTube, TikTok, Facebook, Instagram, X, LinkedIn, etc.) are supported.`
      );
    }

    logEvent("info", "Download complete, uploading to R2", {
      correlationId,
      jobId: job.id,
      sizeBytes: fileBuffer.length,
      action: "ingest-url",
    });

    const client = getR2Client();
    const bucket = process.env.CLOUDFLARE_R2_BUCKET_NAME!;
    const r2Key = buildR2Key(workspaceId, projectId, fileName);
    const endpointHost = new URL(process.env.CLOUDFLARE_R2_ENDPOINT!).hostname;

    try {
      await uploadToR2(client, bucket, r2Key, fileBuffer, detectedMimeType);
    } catch (r2Error) {
      const err = r2Error as Error & {
        name?: string;
        $metadata?: { httpStatusCode?: number };
        bucket?: string;
        key?: string;
        region?: string;
        hostId?: string;
        code?: string;
      };
      logEvent("error", "R2 PutObject failed", {
        correlationId,
        jobId: job.id,
        workspaceId,
        bucket,
        r2Key,
        endpointHost,
        errorCode: err.code ?? err.name ?? "UnknownError",
        httpStatusCode: err.$metadata?.httpStatusCode,
        message: err.message,
        action: "ingest-url",
      });
      throw err;
    }

    // Verify the object was written
    const head = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: r2Key })
    );

    const actualSize = head.ContentLength ?? fileBuffer.length;

    // Mark asset READY
    const mediaKind: MediaKind = kind === "audio" ? MediaKind.SOURCE_AUDIO : MediaKind.SOURCE_VIDEO;
    const sourceType = kind === "audio" ? SourceType.AUDIO : SourceType.VIDEO;
    const purgeAfter = new Date(
      Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
    );

    const updatedAsset = await prisma.mediaAsset.update({
      where: { id: assetId, workspaceId },
      data: {
        status: MediaStatus.READY,
        storageKey: r2Key,
        mimeType: detectedMimeType,
        sizeBytes: BigInt(actualSize),
        durationMs: null,
        checksum: null,
        purgeAfter,
      },
    });

    // Mark project READY
    await prisma.project.update({
      where: { id: projectId, workspaceId },
      data: {
        status: ProjectStatus.READY,
        sourceUrl: url,
        sourcePlatform: R2_STORAGE_PROVIDER,
        durationMs: null,
        processingCompletedAt: new Date(),
        errorCode: null,
        errorMessage: null,
      },
    });

    logEvent("info", "INGEST_URL job completed", {
      correlationId,
      jobId: job.id,
      workspaceId,
      projectId,
      assetId,
      r2Key,
      sizeBytes: actualSize.toString(),
      action: "ingest-url",
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logEvent("error", "INGEST_URL job failed", {
      correlationId,
      jobId: job.id,
      workspaceId,
      projectId,
      assetId,
      url,
      errorCode: "INGEST_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
      action: "ingest-url",
    });

    // Mark asset FAILED
    await prisma.mediaAsset
      .update({
        where: { id: assetId, workspaceId },
        data: { status: MediaStatus.FAILED },
      })
      .catch((updateError) => {
        logEvent("error", "Failed to mark asset as FAILED", {
          correlationId,
          jobId: job.id,
          assetId,
          errorName: updateError instanceof Error ? updateError.name : "UnknownError",
          action: "ingest-url",
        });
      });

    // Mark project FAILED
    await prisma.project
      .update({
        where: { id: projectId, workspaceId },
        data: {
          status: ProjectStatus.FAILED,
          errorCode: "INGEST_FAILED",
          errorMessage: errorMessage.slice(0, 1000),
        },
      })
      .catch((updateError) => {
        logEvent("error", "Failed to mark project as FAILED", {
          correlationId,
          jobId: job.id,
          projectId,
          errorName: updateError instanceof Error ? updateError.name : "UnknownError",
          action: "ingest-url",
        });
      });

    throw error;
  }
}
