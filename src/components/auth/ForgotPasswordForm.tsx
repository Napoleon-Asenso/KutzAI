"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import {
  validateEmail,
  validateEmailWhileTyping,
} from "@/lib/validation/fields";
import { requestPasswordResetAction } from "@/server/actions/auth";
import styles from "./AuthShell.module.css";

const initialState: ActionResult<{ submitted: true }> | null = null;

interface ForgotPasswordFormProps {
  csrfToken: string;
}

export function ForgotPasswordForm({ csrfToken }: ForgotPasswordFormProps) {
  const [state, formAction, isPending] = useActionState(
    requestPasswordResetAction,
    initialState
  );

  const error = state && !state.ok ? state.error : null;

  if (state?.ok) {
    return (
      <div className={styles.form} role="status">
        <Badge variant="success">Check your inbox</Badge>
        <p className={styles.subtitle}>
          If an account exists for that email, we sent a password reset link.
          The link expires in 30 minutes.
        </p>
        <p className={styles.footer}>
          <Link href="/login" className={styles.footerLink}>
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <form
        action={formAction}
        className={styles.form}
        noValidate
      >
        <input type="hidden" name="csrfToken" value={csrfToken} />
        {error ? (
          <div className={styles.errorBanner} role="alert">
            <span>{error.message}</span>
            <span className={styles.errorMeta}>
              {error.nextAction} (Ref: {error.correlationId})
            </span>
          </div>
        ) : null}

        <Input
          id="forgot-password-email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          className={styles.control}
          error={error?.fieldErrors?.email}
          validate={validateEmailWhileTyping}
          validateOnBlur={validateEmail}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isPending}
          loadingLabel="Sending reset link"
          className={styles.controlButton}
        >
          Send reset link
        </Button>

        <p className={styles.visuallyHidden} role="status" aria-live="polite">
          {isPending ? "Sending your password reset link. Please wait." : ""}
        </p>
      </form>
    </>
  );
}
