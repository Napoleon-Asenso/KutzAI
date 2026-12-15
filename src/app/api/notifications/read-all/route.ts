import { NextResponse } from "next/server";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { WorkspaceAuthError } from "@/lib/authz/workspace";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { markAllNotificationsRead } from "@/server/services/notification-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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

  try {
    const updated = await markAllNotificationsRead();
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

    logEvent("error", "Marking all notifications read failed", {
      correlationId,
      action: "notifications.read-all",
      errorCode: "NOTIFICATIONS_UPDATE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "NOTIFICATIONS_UPDATE_FAILED",
      "Notifications could not be updated.",
      "Try again in a moment.",
      correlationId
    );
  }
}
