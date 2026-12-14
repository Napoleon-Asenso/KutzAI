"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { ActionResult } from "@/lib/validation/errors";
import {
  getRemainingPasswordRequirements,
  validateEmail,
  validateEmailWhileTyping,
  validateFullName,
  validateFullNameWhileTyping,
  validatePassword,
} from "@/lib/validation/fields";
import { signupAction } from "@/server/actions/auth";
import { GoogleAuthOptions } from "./GoogleAuthOptions";
import styles from "./AuthShell.module.css";

const initialState: ActionResult<{ redirectTo: string }> | null = null;

interface SignupFormProps {
  csrfToken: string;
  idempotencyKey: string;
}

export function SignupForm({
  csrfToken,
  idempotencyKey,
}: SignupFormProps) {
  const [state, formAction, isPending] = useActionState(
    signupAction,
    initialState
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const error = state && !state.ok ? state.error : null;
  const remainingPasswordRequirements =
    getRemainingPasswordRequirements(password);
  const isPasswordValid =
    password.length > 0 && remainingPasswordRequirements.length === 0;
  const isFormFilled =
    name.trim().length > 0 &&
    email.trim().length > 0 &&
    isPasswordValid;

  return (
    <>
      <form
        action={formAction}
        className={styles.form}
        noValidate
      >
        <input type="hidden" name="csrfToken" value={csrfToken} />
        <input
          type="hidden"
          name="idempotencyKey"
          value={idempotencyKey}
        />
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
          id="signup-name"
          name="name"
          type="text"
          label="Full name"
          autoComplete="name"
          placeholder="Maya Lin"
          required
          className={styles.control}
          error={error?.fieldErrors?.name}
          validate={validateFullNameWhileTyping}
          validateOnBlur={validateFullName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onValueTrimmed={setName}
        />

        <Input
          id="signup-email"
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
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          onValueTrimmed={setEmail}
        />

        <Input
          id="signup-password"
          name="password"
          type="password"
          label="Password"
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

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isPending}
          loadingLabel="Creating workspace"
          disabled={!isFormFilled}
          className={styles.controlButton}
        >
          Create free account
        </Button>

        <p className={styles.visuallyHidden} role="status" aria-live="polite">
          {isPending ? "Creating your account. Please wait." : ""}
        </p>
      </form>
    </>
  );
}
