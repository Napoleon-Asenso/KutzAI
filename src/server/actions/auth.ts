"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth/session";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import {
  rotateCsrfToken,
  validateCsrfFormData,
  validateCsrfTokenValue,
} from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  emailVerificationSchema,
  loginSchema,
  onboardingSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  signupIdempotencyKeySchema,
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
import {
  requestPasswordReset,
  resetPassword,
} from "@/server/services/password-reset-service";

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

function csrfFailure(correlationId: string): ActionResult<never> {
  return fail(
    "AUTH_CSRF_INVALID",
    "Your session expired before the request was sent.",
    "Refresh the page and try again.",
    correlationId
  );
}

export async function signupAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }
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

  const idempotencyKey = signupIdempotencyKeySchema.safeParse(
    formData.get("idempotencyKey")
  );
  if (!idempotencyKey.success) {
    return fail(
      "VALIDATION_ERROR",
      "We could not verify this signup request.",
      "Refresh the page and try again.",
      correlationId
    );
  }

  const result = await registerUser(parsed.data, idempotencyKey.data, ip);
  if (result.ok) {
    await rotateCsrfToken();
    redirect(result.data.redirectTo);
  }
  return result;
}

export async function loginAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }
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

  const result = await authenticateUser(parsed.data, ip);
  if (result.ok) {
    await rotateCsrfToken();
    redirect(result.data.redirectTo);
  }
  return result;
}

export async function completeOnboardingAction(
  _prevState: ActionResult<{ redirectTo: string }> | null,
  formData: FormData
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }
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
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }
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

export async function resendVerificationEmailAction(
  csrfToken: string
): Promise<ActionResult<{ sentAt: string }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfTokenValue(csrfToken))) {
    return csrfFailure(correlationId);
  }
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

export async function requestPasswordResetAction(
  _prevState: ActionResult<{ submitted: true }> | null,
  formData: FormData
): Promise<ActionResult<{ submitted: true }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }

  const parsed = passwordResetRequestSchema.safeParse({
    email: formData.get("email"),
  });

  if (!parsed.success) {
    return fail(
      "VALIDATION_ERROR",
      "Please enter a valid email address.",
      "Review the email and submit again.",
      correlationId,
      mapZodFieldErrors(parsed.error.issues)
    );
  }

  const ip = await getClientIp();
  return requestPasswordReset(parsed.data, ip);
}

export async function resetPasswordAction(
  _prevState: ActionResult<{ reset: true }> | null,
  formData: FormData
): Promise<ActionResult<{ reset: true }>> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    return csrfFailure(correlationId);
  }

  const parsed = passwordResetSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path[0] === "token")) {
      return fail(
        "AUTH_PASSWORD_RESET_INVALID",
        "This password reset link is invalid or expired.",
        "Request a new reset link and try again.",
        correlationId
      );
    }

    return fail(
      "VALIDATION_ERROR",
      "Please fix the highlighted fields.",
      "Review the form errors and submit again.",
      correlationId,
      mapZodFieldErrors(parsed.error.issues)
    );
  }

  const ip = await getClientIp();
  const result = await resetPassword(parsed.data, ip);
  if (result.ok) {
    await rotateCsrfToken();
  }
  return result;
}

export async function logoutAction(formData: FormData): Promise<void> {
  const correlationId = createCorrelationId();
  if (!(await validateCsrfFormData(formData))) {
    logEvent("warn", "Logout request had an invalid CSRF token", {
      correlationId,
      errorCode: "AUTH_CSRF_INVALID",
    });
  }

  // Logout always invalidates the server-side session, even if the CSRF token
  // was stale, so a browser cannot be left in a half-authenticated state.
  await signOutUser();
  await rotateCsrfToken();
  redirect("/login");
}
