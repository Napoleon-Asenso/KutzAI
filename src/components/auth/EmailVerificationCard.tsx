"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import {
  resendVerificationEmailAction,
  verifyEmailAction,
} from "@/server/actions/auth";
import styles from "./EmailVerificationCard.module.css";

interface EmailVerificationCardProps {
  email: string;
  csrfToken: string;
}

const initialVerifyState: ActionResult<{ verified: true }> | null = null;

export function EmailVerificationCard({
  email,
  csrfToken,
}: EmailVerificationCardProps) {
  const router = useRouter();
  const [verifyState, verifyFormAction, isVerifying] = useActionState(
    verifyEmailAction,
    initialVerifyState
  );
  const [resendState, setResendState] = useState<ActionResult<{
    sentAt: string;
  }> | null>(null);
  const [isResending, startResend] = useTransition();

  const error = verifyState && !verifyState.ok ? verifyState.error : null;
  const codeError = error?.fieldErrors?.code;
  const isVerified = Boolean(verifyState?.ok);

  useEffect(() => {
    if (!isVerified) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      router.refresh();
    }, 5000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [isVerified, router]);

  function handleResend() {
    startResend(async () => {
      const result = await resendVerificationEmailAction(csrfToken);
      setResendState(result);
    });
  }

  if (isVerified) {
    return (
      <Card variant="elevated" className={styles.card}>
        <Badge variant="success">Verified</Badge>
        <h2 className={styles.title}>Email verified</h2>
        <p className={styles.text}>
          Your email address is confirmed. You can keep using fluxAi.
        </p>
      </Card>
    );
  }

  return (
    <Card variant="elevated" className={styles.card}>
      <div className={styles.header}>
        <Badge variant="warning">Action needed</Badge>
        <h2 className={styles.title}>Verify your email</h2>
      </div>

      <p className={styles.text}>
        We sent a 4-digit code to <span className={styles.email}>{email}</span>.
        It can take a minute to arrive. Enter it below to confirm your address.
      </p>

      {error && !codeError ? (
        <div className={styles.banner} role="alert">
          <span>{error.message}</span>
          <span className={styles.bannerMeta}>
            {error.nextAction} (Ref: {error.correlationId})
          </span>
        </div>
      ) : null}

      <form
        action={verifyFormAction}
        className={styles.form}
        noValidate
      >
        <input type="hidden" name="csrfToken" value={csrfToken} />
        <Input
          id="email-verification-code"
          name="code"
          type="text"
          label="4-digit verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={4}
          pattern="[0-9]{4}"
          hint="The code expires 10 minutes after it is sent."
          required
          error={codeError}
        />

        <div className={styles.actions}>
          <Button type="submit" variant="primary" size="md" disabled={isVerifying}>
            {isVerifying ? "Verifying..." : "Verify email"}
          </Button>
        </div>
      </form>

      <div className={styles.resend}>
        <p className={styles.resendText}>
          Did not get the code? Check your spam folder or request another one.
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleResend}
          disabled={isResending}
        >
          {isResending ? "Sending..." : "Resend code"}
        </Button>
      </div>

      {resendState?.ok ? (
        <p className={styles.success} role="status">
          A new code is on its way. It can take a minute to arrive.
        </p>
      ) : null}

      {resendState && !resendState.ok ? (
        <p className={styles.error} role="alert">
          {resendState.error.message} {resendState.error.nextAction} (Ref:{" "}
          {resendState.error.correlationId})
        </p>
      ) : null}
    </Card>
  );
}
