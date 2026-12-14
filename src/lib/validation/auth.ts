import { z } from "zod";
import { PASSWORD_RESET_TOKEN_PATTERN } from "@/lib/auth/password-reset-policy";
import {
  countFullNameWords,
  FULL_NAME_ERROR,
  FULL_NAME_MIN_WORDS,
  FULL_NAME_PATTERN,
  FULL_NAME_WORDS_ERROR,
  normalizeEmail,
  PASSWORD_REQUIREMENTS,
} from "./fields";

const emailSchema = z.preprocess(
  (value) => (typeof value === "string" ? normalizeEmail(value) : value),
  z.string().email("Enter a valid email address.")
);

const passwordSchema = z
  .string()
  .max(128, "Password must be 128 characters or fewer.")
  .superRefine((value, context) => {
    for (const requirement of PASSWORD_REQUIREMENTS) {
      if (!requirement.isMet(value)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: requirement.errorMessage,
        });
      }
    }
  });

export const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter your name (at least 2 characters).")
    .max(80, "Name must be 80 characters or fewer.")
    .regex(FULL_NAME_PATTERN, FULL_NAME_ERROR)
    .refine(
      (value) => countFullNameWords(value) >= FULL_NAME_MIN_WORDS,
      FULL_NAME_WORDS_ERROR
    ),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Enter your password.")
    .max(128, "Password must be 128 characters or fewer."),
});

export const passwordResetRequestSchema = z.object({
  email: emailSchema,
});

export const passwordResetSchema = z
  .object({
    token: z
      .string()
      .regex(
        PASSWORD_RESET_TOKEN_PATTERN,
        "This password reset link is invalid or expired."
      ),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const signupIdempotencyKeySchema = z
  .string()
  .uuid("Refresh the signup page and try again.");

export const emailVerificationSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Enter the 4-digit code from your email."),
});

export const onboardingSchema = z.object({
  workspaceName: z
    .string()
    .trim()
    .min(2, "Workspace name must be at least 2 characters.")
    .max(64, "Workspace name must be 64 characters or fewer."),
  defaultFocus: z.enum(["CLIPS_AND_DOCX", "SHORT_CLIPS", "DOCX_DELIVERABLES"]),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type SignupIdempotencyKey = z.infer<
  typeof signupIdempotencyKeySchema
>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PasswordResetRequestInput = z.infer<
  typeof passwordResetRequestSchema
>;
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;
export type EmailVerificationInput = z.infer<typeof emailVerificationSchema>;
export type OnboardingInput = z.infer<typeof onboardingSchema>;
