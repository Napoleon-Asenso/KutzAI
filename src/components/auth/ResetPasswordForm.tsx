"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import {
  getRemainingPasswordRequirements,
  validatePassword,
} from "@/lib/validation/fields";
import { resetPasswordAction } from "@/server/actions/auth";
import styles from "./AuthShell.module.css";

const initialState: ActionResult<{ reset: true }> | null = null;

interface ResetPasswordFormProps {
  csrfToken: string;
  token: string;
}

export function ResetPasswordForm({
  csrfToken,
  token,
}: ResetPasswordFormProps) {
  const [state, formAction, isPending] = useActionState(
    resetPasswordAction,
    initialState
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const error = state && !state.ok ? state.error : null;
  const remainingPasswordRequirements =
    getRemainingPasswordRequirements(password);
  const isPasswordValid =
    password.length > 0 && remainingPasswordRequirements.length === 0;
  const passwordsMatch =
    confirmPassword.length > 0 && password === confirmPassword;

  function validateConfirmation(value: string): string | undefined {
    if (value.length === 0) {
      return undefined;
    }
    return value === password ? undefined : "Passwords do not match.";
  }

  if (!token) {
    return (
      <div className={styles.form} role="status">
        <Badge variant="warning">Link expired</Badge>
        <p className={styles.subtitle}>
          This password reset link is invalid or expired. Request a new link to
          continue.
        </p>
        <p className={styles.footer}>
          <Link href="/login?mode=reset" className={styles.footerLink}>
            Request a new link
          </Link>
        </p>
      </div>
    );
  }

  if (state?.ok) {
    return (
      <div className={styles.form} role="status">
        <Badge variant="success">Password updated</Badge>
        <p className={styles.subtitle}>
          Your password has been changed. Sign in with your new password.
        </p>
        <p className={styles.footer}>
          <Link href="/login" className={styles.footerLink}>
            Sign in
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
        <input type="hidden" name="token" value={token} />

        {error ? (
          <div className={styles.errorBanner} role="alert">
            <span>{error.message}</span>
            <span className={styles.errorMeta}>
              {error.nextAction} (Ref: {error.correlationId})
            </span>
          </div>
        ) : null}

        <Input
          id="reset-password-new"
          name="password"
          type="password"
          label="New password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          requirements={remainingPasswordRequirements}
          required
          className={styles.control}
          error={error?.fieldErrors?.password}
          validateOnBlur={validatePassword}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        <Input
          id="reset-password-confirm"
          name="confirmPassword"
          type="password"
          label="Confirm new password"
          autoComplete="new-password"
          placeholder="Repeat your new password"
          required
          className={styles.control}
          error={error?.fieldErrors?.confirmPassword}
          validate={validateConfirmation}
          validateOnBlur={validateConfirmation}
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isPending}
          loadingLabel="Updating password"
          disabled={!isPasswordValid || !passwordsMatch}
          className={styles.controlButton}
        >
          Update password
        </Button>

        <p className={styles.visuallyHidden} role="status" aria-live="polite">
          {isPending ? "Updating your password. Please wait." : ""}
        </p>
      </form>
    </>
  );
}
