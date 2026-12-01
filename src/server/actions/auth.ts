"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createCorrelationId } from "@/lib/observability/logger";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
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

export async function logoutAction(): Promise<void> {
  await signOutUser();
  redirect("/login");
}
