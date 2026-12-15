import "server-only";
import { NextResponse } from "next/server";
import { createCorrelationId } from "@/lib/observability/logger";
import type { AppError } from "@/lib/validation/errors";

export const AUTH_NEXT_ACTION =
  "Sign in again, or switch to a workspace you belong to.";

/**
 * One error shape for every JSON endpoint: stable code, plain-language
 * message, next action, and a correlation ID the user can quote to support.
 */
export function apiError(
  status: number,
  code: string,
  message: string,
  nextAction: string,
  correlationId: string = createCorrelationId()
): NextResponse<{ ok: false; error: AppError }> {
  return NextResponse.json(
    {
      ok: false as const,
      error: { code, message, nextAction, correlationId },
    },
    { status }
  );
}
