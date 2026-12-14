import "server-only";
import { after } from "next/server";
import { buildWelcomeEmail } from "@/lib/email/welcome-message";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getEmailProvider } from "@/lib/providers/email";
import { normalizeEmail } from "@/lib/validation/fields";

interface WelcomeTarget {
  userId: string;
  email: string;
}

function getSafeEmailErrorDetails(err: unknown): {
  detail: string;
  providerCode?: string;
  responseCode?: number;
} {
  if (!(err instanceof Error)) {
    return { detail: "unknown" };
  }
  const extra = err as Error & { code?: unknown; responseCode?: unknown };
  return {
    detail: err.name,
    ...(typeof extra.code === "string" ? { providerCode: extra.code } : {}),
    ...(typeof extra.responseCode === "number"
      ? { responseCode: extra.responseCode }
      : {}),
  };
}

/**
 * Confirms the account still exists and matches the email captured at signup,
 * then delivers the welcome message. The recipient address always comes from
 * the database, never from the signup input.
 */
async function deliverWelcomeEmail(target: WelcomeTarget): Promise<void> {
  const correlationId = createCorrelationId();

  try {
    const account = await prisma.user.findUnique({
      where: { id: target.userId },
      select: { id: true, email: true, name: true },
    });

    if (
      !account ||
      normalizeEmail(account.email) !== normalizeEmail(target.email)
    ) {
      logEvent(
        "warn",
        "Skipped welcome email because the account could not be verified",
        {
          correlationId,
          userId: target.userId,
          errorCode: "WELCOME_EMAIL_ACCOUNT_UNVERIFIED",
        }
      );
      return;
    }

    const message = buildWelcomeEmail(account.name ?? "");
    await getEmailProvider().send({
      to: account.email,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });

    logEvent("info", "Welcome email sent", {
      correlationId,
      userId: account.id,
    });
  } catch (err) {
    // The welcome message is informational. A delivery failure must never
    // affect the account or the signup response.
    logEvent("error", "Welcome email delivery failed", {
      correlationId,
      userId: target.userId,
      errorCode: "WELCOME_EMAIL_FAILED",
      ...getSafeEmailErrorDetails(err),
    });
  }
}

/**
 * Sends the welcome message after the signup response so account creation is
 * never blocked by the mail provider.
 */
export function queueWelcomeEmail(target: WelcomeTarget): void {
  try {
    after(async () => {
      await deliverWelcomeEmail(target);
    });
  } catch (err) {
    logEvent("error", "Could not schedule welcome email", {
      correlationId: createCorrelationId(),
      userId: target.userId,
      errorCode: "WELCOME_EMAIL_SCHEDULE_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
  }
}
