import { NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { WorkspaceAuthError } from "@/lib/authz/workspace";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { markNotificationRead } from "@/server/services/notification-service";

export const dynamic = "force-dynamic";

const notificationIdSchema = z.string().cuid();

interface RouteContext {
  params: Promise<{ notificationId: string }>;
}

export async function POST(request: Request, { params }: RouteContext) {
  const correlationId = createCorrelationId();

  const csrfToken = request.headers.get(CSRF_HEADER_NAME);
  if (!(await validateCsrfTokenValue(csrfToken))) {
    return apiError(
      403,
      "CSRF_INVALID",
      "Your session could not be verified.",
      "Refresh the page, then try again.",
      correlationId
    );
  }

  const parsed = notificationIdSchema.safeParse((await params).notificationId);
  if (!parsed.success) {
    return apiError(
      400,
      "NOTIFICATION_ID_INVALID",
      "That notification reference is not valid.",
      "Refresh the page and open notifications again.",
      correlationId
    );
  }

  try {
    const updated = await markNotificationRead(parsed.data);
    return NextResponse.json({ ok: true, data: { updated } });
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

    logEvent("error", "Marking a notification read failed", {
      correlationId,
      action: "notifications.read",
      errorCode: "NOTIFICATIONS_UPDATE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "NOTIFICATIONS_UPDATE_FAILED",
      "That notification could not be updated.",
      "Try again in a moment.",
      correlationId
    );
  }
}
