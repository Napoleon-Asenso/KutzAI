import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { WorkspaceRole } from "@prisma/client";
import {
  requireWorkspaceRole,
  WorkspaceAuthError,
} from "@/lib/authz/workspace";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { LINK_URL_MAX_LENGTH } from "@/lib/uploads/media-link";
import { createLinkUpload } from "@/server/services/link-upload-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const linkUploadSchema = z.object({
  url: z.string().trim().min(1).max(LINK_URL_MAX_LENGTH),
  title: z.string().trim().max(255).optional(),
  mediaType: z.enum(["video", "audio"]).optional(),
});

const STORAGE_SETUP_ACTION =
  "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.";

export async function POST(req: Request) {
  const correlationId = createCorrelationId();

  const csrfToken = req.headers.get(CSRF_HEADER_NAME);
  if (!(await validateCsrfTokenValue(csrfToken))) {
    return apiError(
      403,
      "CSRF_INVALID",
      "Your session could not be verified.",
      "Refresh the page, then try again.",
      correlationId
    );
  }

  try {
    const session = await requireWorkspaceRole([
      WorkspaceRole.OWNER,
      WorkspaceRole.ADMIN,
      WorkspaceRole.EDITOR,
    ]);

    const limit = checkRateLimit(
      `uploads:link:${session.workspaceId}`,
      20,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many link uploads.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError(
        400,
        "VALIDATION_ERROR",
        "The request body must be valid JSON.",
        "Paste a media link, then try again.",
        correlationId
      );
    }

    const parsed = linkUploadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Paste a valid media link, then try again.",
        correlationId
      );
    }

    const result = await createLinkUpload({
      workspaceId: session.workspaceId,
      userId: session.userId,
      url: parsed.data.url,
      title: parsed.data.title,
      mediaType: parsed.data.mediaType,
    });

    if (!result.ok) {
      switch (result.code) {
        case "INVALID_LINK_URL":
          return apiError(
            400,
            "INVALID_LINK_URL",
            "That media link is not valid.",
            "Paste a full http:// or https:// link to a media file.",
            correlationId
          );
        case "UNSAFE_LINK_URL":
          return apiError(
            400,
            "UNSAFE_LINK_URL",
            "Links to local or private network addresses are not allowed.",
            "Use a public media link.",
            correlationId
          );
        case "LINK_HOST_UNRESOLVED":
          return apiError(
            400,
            "LINK_HOST_UNRESOLVED",
            "We could not resolve the media link's host.",
            "Check the link for typos, or paste a direct media URL from a public host.",
            correlationId
          );
        case "UNSUPPORTED_LINK_PAGE":
          return apiError(
            400,
            "UNSUPPORTED_LINK_PAGE",
            result.platform
              ? `That looks like a ${result.platform} page link, not a direct media file.`
              : "That looks like a webpage link, not a direct media file.",
            "Paste a direct link to the media file. Platform webpage links are not supported for link uploads.",
            correlationId
          );
        case "UNSUPPORTED_LINK_TYPE":
          return apiError(
            400,
            "UNSUPPORTED_LINK_TYPE",
            "That link points to a file type fluxAi cannot process.",
            "Use a direct MP4, MOV, WebM, MP3, WAV, M4A, or AAC link.",
            correlationId
          );
        case "PROJECT_LIMIT_REACHED":
          return apiError(
            409,
            "PROJECT_LIMIT_REACHED",
            "You have reached your plan's active project limit.",
            "Archive or delete a project, or upgrade your plan, then try again.",
            correlationId
          );
        case "STORAGE_NOT_CONFIGURED":
          return apiError(
            500,
            "STORAGE_NOT_CONFIGURED",
            "Uploads are not configured yet.",
            STORAGE_SETUP_ACTION,
            correlationId
          );
        case "LINK_UPLOAD_REJECTED":
          return apiError(
            422,
            "LINK_UPLOAD_REJECTED",
            "Cloudflare Stream could not fetch or process that media link.",
            "Use a public direct media link, or upload the file directly. Cloudflare Stream may reject private, expired, or audio-only links.",
            correlationId
          );
        case "LINK_UPLOAD_UNAVAILABLE":
          return apiError(
            503,
            "LINK_UPLOAD_UNAVAILABLE",
            "Cloudflare Stream is temporarily unavailable.",
            "Try again in a moment.",
            correlationId
          );
        default:
          logEvent("error", "Link upload failed", {
            correlationId,
            workspaceId: session.workspaceId,
            action: "uploads.link",
            errorCode: result.code,
          });
          return apiError(
            500,
            "LINK_UPLOAD_FAILED",
            "Could not start the link upload.",
            "Try again in a moment.",
            correlationId
          );
      }
    }

    return NextResponse.json({ ok: true, data: result.data });
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return apiError(
        error.statusCode,
        error.code,
        error.message,
        AUTH_NEXT_ACTION,
        correlationId
      );
    }

    logEvent("error", "Link upload request failed", {
      correlationId,
      action: "uploads.link",
      errorCode: "LINK_UPLOAD_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "LINK_UPLOAD_FAILED",
      "Could not start the link upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
