import { NextResponse } from "next/server";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { WorkspaceAuthError } from "@/lib/authz/workspace";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getNotificationFeed } from "@/server/services/notification-service";

export const dynamic = "force-dynamic";

export async function GET() {
  const correlationId = createCorrelationId();

  try {
    const feed = await getNotificationFeed();
    return NextResponse.json({ ok: true, data: feed });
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

    logEvent("error", "Notification feed failed", {
      correlationId,
      action: "notifications.list",
      errorCode: "NOTIFICATIONS_UNAVAILABLE",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "NOTIFICATIONS_UNAVAILABLE",
      "Notifications could not be loaded.",
      "Try again in a moment.",
      correlationId
    );
  }
}
