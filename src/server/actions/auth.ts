"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { createCorrelationId } from "@/lib/observability/logger";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  emailVerificationSchema,
  loginSchema,
  onboardingSchema,
  signupSchema,
} from "@/lib/validation/auth";
import { ActionResult, fail } from "@/lib/validation/errors";
import {
  authenticateUser,
  registerUser,
  signOutUser,
} from "@/server/services/auth-service";
import {
  resendVerificationEmail,
  verifyEmailCode,
} from "@/server/services/email-verification-service";
import { completeOnboarding } from "@/server/services/onboarding-service";

async function getClientIp(): Promise<string> {
  const headerStore = await headers();
  const forwarded = headerStore.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() ?? "unknown";
  }
  return headerStore.get("x-real-ip") ?? "local";
}

function mapZodFieldErrors(
  issues: Array<{ path: (string | number)[]; message: string }>
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export async function signupAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  const ip = await getClientIp();
  const rate = checkRateLimit(`signup:${ip}`, 10, 60_000);
  if (!rate.allowed) {
    return fail(
      "RATE_LIMITED",
      "Too many signup attempts.",
      `Wait ${rate.retryAfterSeconds} seconds and try again.`,
      correlationId
    );
  }

  const parsed = signupSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Please fix the highlighted fields.",
      "Review the form errors and submit again.",
      correlationId,
      mapZodFieldErrors(parsed.error.issues)
    );
  }

  const result = await registerUser(parsed.data);
  if (result.ok) {
    redirect(result.data.redirectTo);
  }
  return result;
}

export async function loginAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  const ip = await getClientIp();
  const rate = checkRateLimit(`login:${ip}`, 15, 60_000);
  if (!rate.allowed) {
    return fail(
      "RATE_LIMITED",
      "Too many sign-in attempts.",
      `Wait ${rate.retryAfterSeconds} seconds and try again.`,
      correlationId
    );
  }

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Please enter a valid email and password.",
      "Review the form errors and submit again.",
      correlationId,
      mapZodFieldErrors(parsed.error.issues)
    );
  }

  const result = await authenticateUser(parsed.data);
  if (result.ok) {
    redirect(result.data.redirectTo);
  }
  return result;
}

export async function completeOnboardingAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  const parsed = onboardingSchema.safeParse({
    workspaceName: formData.get("workspaceName"),
    defaultFocus: formData.get("defaultFocus"),
  });

  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Please fix the highlighted fields.",
      "Review your workspace settings and try again.",
      correlationId,
      mapZodFieldErrors(parsed.error.issues)
    );
  }

  const result = await completeOnboarding(parsed.data);
  if (result.ok) {
    redirect(result.data.redirectTo);
  }
  return result;
}

export async function verifyEmailAction(
  _prevState: ActionResult<{ verified: true }> | null,
  formData: FormData
): Promise<ActionResult<{ verified: true }>> {
  const correlationId = createCorrelationId();
  const session = await getSessionContext();
  if (!session) {
    return fail(
      "AUTH_REQUIRED",
      "Sign in to verify your email.",
      "Sign in again to continue.",
      correlationId
    );
  }

  const rate = checkRateLimit(
    `verify-email:${session.userId}`,
    10,
    10 * 60_000
  );
  if (!rate.allowed) {
    return fail(
      "RATE_LIMITED",
      "Too many verification attempts.",
      `Wait ${rate.retryAfterSeconds} seconds and try again.`,
      correlationId
    );
  }

  const parsed = emailVerificationSchema.safeParse({
    code: formData.get("code"),
  });

  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Please fix the highlighted field.",
      "Enter the 4-digit code from your email.",
      correlationId,
      {
        code:
          parsed.error.issues[0]?.message ??
          "Enter the 4-digit code from your email.",
      }
    );
  }

  const result = await verifyEmailCode(session.userId, parsed.data.code);
  if (result.ok) {
    revalidatePath("/dashboard");
  }
  return result;
}

export async function resendVerificationEmailAction(): Promise<
  ActionResult<{ sentAt: string }>
> {
  const correlationId = createCorrelationId();
  const session = await getSessionContext();
  if (!session) {
    return fail(
      "AUTH_REQUIRED",
      "Sign in to request a verification code.",
      "Sign in again to continue.",
      correlationId
    );
  }

  const rate = checkRateLimit(
    `resend-email-verification:${session.userId}`,
    3,
    10 * 60_000
  );
  if (!rate.allowed) {
    return fail(
      "RATE_LIMITED",
      "Too many code requests.",
      `Wait ${rate.retryAfterSeconds} seconds and try again.`,
      correlationId
    );
  }

  return resendVerificationEmail(session.userId);
}

export async function logoutAction(): Promise<void> {
  await signOutUser();
  redirect("/login");
}
