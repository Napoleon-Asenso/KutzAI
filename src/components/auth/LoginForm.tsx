"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import {
  validateEmail,
  validateEmailWhileTyping,
} from "@/lib/validation/fields";
import { loginAction } from "@/server/actions/auth";
import { GoogleAuthOptions } from "./GoogleAuthOptions";
import styles from "./AuthShell.module.css";

const initialState: ActionResult<{ redirectTo: string }> | null = null;

interface LoginFormProps {
  csrfToken: string;
}

export function LoginForm({ csrfToken }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    loginAction,
    initialState
  );

  const error = state && !state.ok ? state.error : null;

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

        <GoogleAuthOptions controlClassName={styles.controlButton} />

        <Input
          id="login-email"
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

        <Input
          id="login-password"
          name="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          placeholder="Enter your password"
          required
          className={styles.control}
          error={error?.fieldErrors?.password}
        />

        <p className={styles.helperRow}>
          <Link href="/login/forgot-password" className={styles.footerLink}>
            Forgot password?
          </Link>
        </p>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          disabled={isPending}
          className={styles.controlButton}
        >
          {isPending ? "Signing in..." : "Sign in"}
        </Button>
      </form>

      <p className={styles.footer}>
        New to fluxAi?{" "}
        <Link href="/login?mode=signup" className={styles.footerLink}>
          Create a free workspace
        </Link>
      </p>
    </>
  );
}
