"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import { signupAction } from "@/server/actions/auth";
import styles from "./AuthShell.module.css";

const initialState: ActionResult<{ redirectTo: string }> | null = null;

export function SignupForm() {
  const [state, formAction, isPending] = useActionState(
    signupAction,
    initialState
  );

  const error = state && !state.ok ? state.error : null;

  return (
    <>
      <form action={formAction} className={styles.form} noValidate>
        {error ? (
          <div className={styles.errorBanner} role="alert">
            <span>{error.message}</span>
            <span className={styles.errorMeta}>
              {error.nextAction} (Ref: {error.correlationId})
            </span>
          </div>
        ) : null}

        <Input
          id="signup-name"
          name="name"
          type="text"
          label="Full name"
          autoComplete="name"
          placeholder="Maya Lin"
          required
          error={error?.fieldErrors?.name}
        />

        <Input
          id="signup-email"
          name="email"
          type="email"
          label="Email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          error={error?.fieldErrors?.email}
        />

        <Input
          id="signup-password"
          name="password"
          type="password"
          label="Password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint="Minimum 8 characters. No payment method required for the Free plan."
          required
          error={error?.fieldErrors?.password}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          disabled={isPending}
        >
          {isPending ? "Creating workspace..." : "Create free account"}
        </Button>
      </form>

      <p className={styles.footer}>
        Already have an account?{" "}
        <Link href="/login" className={styles.footerLink}>
          Sign in
        </Link>
      </p>
    </>
  );
}
