"use client";

import { useState } from "react";
import type {
  ChangeEvent,
  FocusEvent,
  InputHTMLAttributes,
} from "react";
import { Eye, EyeOff } from "lucide-react";
import styles from "./Input.module.css";
import { useInputModality } from "./use-input-modality";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  requirements?: readonly string[];
  validate?: (value: string) => string | undefined;
  validateOnBlur?: (value: string) => string | undefined;
  /** Lets controlled inputs sync state after focus/blur trimming. */
  onValueTrimmed?: (value: string) => void;
}

export function Input({
  id,
  label,
  hint,
  error,
  requirements,
  required = false,
  validate,
  validateOnBlur,
  onValueTrimmed,
  onFocus,
  onBlur,
  onChange,
  type = "text",
  value,
  defaultValue,
  disabled = false,
  className = "",
  ...props
}: InputProps) {
  const [localError, setLocalError] = useState<string | null>(null);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [hasContent, setHasContent] = useState(
    () => String(defaultValue ?? value ?? "").length > 0
  );

  useInputModality();
  const shownError = error ?? localError ?? undefined;

  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const requirementsId = `${id}-requirements`;
  const hasRequirements = Boolean(requirements && requirements.length > 0);

  const describedBy =
    [
      shownError ? errorId : null,
      hint ? hintId : null,
      hasRequirements ? requirementsId : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  const isPassword = type === "password";
  const hasValue =
    value !== undefined ? String(value).length > 0 : hasContent;
  const showPasswordToggle = isPassword && hasValue && !disabled;

  function trimValue(input: HTMLInputElement): void {
    // Passwords may legitimately contain leading or trailing spaces. Use the
    // original prop because revealing the password changes the DOM type.
    if (isPassword) {
      return;
    }
    const trimmed = input.value.trim();
    if (trimmed !== input.value) {
      input.value = trimmed;
      onValueTrimmed?.(trimmed);
    }
  }

  function handleFocus(event: FocusEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    trimValue(input);
    setHasContent(input.value.length > 0);
    onFocus?.(event);
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    trimValue(input);
    setHasContent(input.value.length > 0);

    const currentValue = input.value;
    if (required && currentValue.trim().length === 0) {
      setLocalError(`${label} is required.`);
    } else {
      setLocalError(
        (validateOnBlur ?? validate)?.(currentValue) ?? null
      );
    }
    onBlur?.(event);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const currentValue = event.currentTarget.value;
    setHasContent(currentValue.length > 0);

    if (validate) {
      setLocalError(
        currentValue.trim().length === 0
          ? null
          : (validate(currentValue) ?? null)
      );
    } else if (localError && currentValue.trim().length > 0) {
      setLocalError(null);
    }
    onChange?.(event);
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.control}>
        <input
          id={id}
          type={isPassword && isPasswordVisible ? "text" : type}
          value={value}
          defaultValue={defaultValue}
          disabled={disabled}
          required={required}
          aria-invalid={Boolean(shownError)}
          aria-describedby={describedBy}
          className={[
            styles.input,
            isPassword ? styles.passwordInput : "",
            shownError ? styles.inputError : "",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onChange={handleChange}
          {...props}
        />
        {showPasswordToggle ? (
          <button
            type="button"
            className={styles.passwordToggle}
            onClick={() => setIsPasswordVisible((visible) => !visible)}
            onMouseDown={(event) => event.preventDefault()}
            aria-label={
              isPasswordVisible ? "Hide password" : "Show password"
            }
            aria-pressed={isPasswordVisible}
            aria-controls={id}
          >
            {isPasswordVisible ? (
              <EyeOff size={18} aria-hidden="true" />
            ) : (
              <Eye size={18} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      {hasRequirements ? (
        <ul
          id={requirementsId}
          className={styles.requirements}
          aria-label="Remaining password requirements"
          aria-live="polite"
        >
          {requirements?.map((requirement) => (
            <li key={requirement}>{requirement}</li>
          ))}
        </ul>
      ) : null}
      {hint && !shownError ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {shownError ? (
        <p id={errorId} className={styles.error} role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
