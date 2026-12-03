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

export const EMAIL_ERROR = "Enter a valid email address.";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
