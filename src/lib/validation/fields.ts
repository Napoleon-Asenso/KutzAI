export const FULL_NAME_PATTERN = /^[\p{L} ]+$/u;

export const FULL_NAME_ERROR =
  "Full name can only contain letters and spaces.";

export const FULL_NAME_MIN_WORDS = 2;

export const FULL_NAME_WORDS_ERROR =
  "Enter your full name (at least two words).";

/**
 * Collapses repeated spaces so empty fragments such as "Maya " or
 * "Maya  Lin" are not counted as extra names.
 */
export function countFullNameWords(value: string): number {
  return value
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
}

function validateFullNameCharacters(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return FULL_NAME_PATTERN.test(trimmed) ? undefined : FULL_NAME_ERROR;
}

/**
 * Full check used on blur and by the server schema. Three or more words are
 * valid so first, middle, and last names are all accepted.
 */
export function validateFullName(value: string): string | undefined {
  const characterError = validateFullNameCharacters(value);
  if (characterError) {
    return characterError;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (countFullNameWords(trimmed) < FULL_NAME_MIN_WORDS) {
    return FULL_NAME_WORDS_ERROR;
  }
  return undefined;
}

/**
 * Typing check: invalid characters are flagged immediately. The word-count
 * error waits until a space is typed, so a first name in progress is not
 * marked invalid on its first keystroke.
 */
export function validateFullNameWhileTyping(
  value: string
): string | undefined {
  const characterError = validateFullNameCharacters(value);
  if (characterError) {
    return characterError;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (
    /\s/.test(value) &&
    countFullNameWords(trimmed) < FULL_NAME_MIN_WORDS
  ) {
    return FULL_NAME_WORDS_ERROR;
  }
  return undefined;
}

export interface PasswordRequirement {
  label: string;
  errorMessage: string;
  isMet: (value: string) => boolean;
}

export const PASSWORD_REQUIREMENTS: readonly PasswordRequirement[] = [
  {
    label: "Min 8 characters",
    errorMessage: "Password must be at least 8 characters.",
    isMet: (value) => value.length >= 8,
  },
  {
    label: "1 uppercase letter",
    errorMessage: "Password must include at least one uppercase letter.",
    isMet: (value) => /[A-Z]/.test(value),
  },
  {
    label: "1 lowercase letter",
    errorMessage: "Password must include at least one lowercase letter.",
    isMet: (value) => /[a-z]/.test(value),
  },
  {
    label: "1 number",
    errorMessage: "Password must include at least one number.",
    isMet: (value) => /[0-9]/.test(value),
  },
  {
    label: "1 special character",
    errorMessage: "Password must include at least one special character.",
    isMet: (value) => /[^A-Za-z0-9]/.test(value),
  },
];

/**
 * Empty input keeps the requirements hidden. Fulfilled rules are omitted, so
 * the list only shows what the user still needs to add.
 */
export function getRemainingPasswordRequirements(value: string): string[] {
  if (value.length === 0) {
    return [];
  }
  return PASSWORD_REQUIREMENTS.filter(
    (requirement) => !requirement.isMet(value)
  ).map((requirement) => requirement.label);
}

/**
 * Returns the first unmet rule so the form can surface one clear next action.
 * Empty input is handled by the required-field check.
 */
export function validatePassword(value: string): string | undefined {
  if (value.length === 0) {
    return undefined;
  }
  return PASSWORD_REQUIREMENTS.find(
    (requirement) => !requirement.isMet(value)
  )?.errorMessage;
}

export const EMAIL_ERROR = "Enter a valid email address.";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalizes account emails before validation, storage, or lookup.
 * PostgreSQL unique indexes are case-sensitive by default, so allowing mixed
 * case would let two accounts claim the same address.
 */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return EMAIL_PATTERN.test(trimmed) ? undefined : EMAIL_ERROR;
}

/**
 * Show the error while the local part is being typed, then stop nagging as
 * soon as a domain starts after the "@". The full check runs on blur.
 */
export function validateEmailWhileTyping(
  value: string
): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (/^[^\s@]+@[^\s@]+/.test(trimmed)) {
    return undefined;
  }
  return EMAIL_ERROR;
}
