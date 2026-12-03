import "server-only";
import { randomUUID } from "node:crypto";

type LogLevel = "info" | "warn" | "error";

interface LogContext {
  correlationId?: string;
  requestId?: string;
  workspaceId?: string;
  userId?: string;
  action?: string;
  errorCode?: string;
  [key: string]: unknown;
}

const SENSITIVE_KEY_PARTS = [
  "password",
  "passwd",
  "passphrase",
  "verificationcode",
];

const SENSITIVE_EXACT_KEYS = new Set([
  "token",
  "secret",
  "authorization",
  "cookie",
  "signedurl",
  "auth_secret",
]);

const BCRYPT_HASH_PATTERN = /\$2[abxy]\$\d{2}\$[./A-Za-z0-9]{53}/g;
const URL_PASSWORD_PARAM_PATTERN =
  /([?&](?:password|passwd|passphrase)=)[^&#\s]*/gi;
const URL_USERINFO_PATTERN =
  /(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^@\s/]+@/gi;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return (
    SENSITIVE_EXACT_KEYS.has(normalized) ||
    SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part))
  );
}

function redactString(value: string): string {
  return value
    .replace(BCRYPT_HASH_PATTERN, "[REDACTED]")
    .replace(URL_PASSWORD_PARAM_PATTERN, "$1[REDACTED]")
    .replace(URL_USERINFO_PATTERN, "$1[REDACTED]@");
}

/**
 * Deep-redacts passwords, password hashes, and credentials before anything is
 * written to the log stream. Any key containing "password", "passwd", or
 * "passphrase" is redacted at every nesting level.
 */
export function redactLogData(
  value: unknown,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (typeof value === "string") {
    return redactString(value);
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value instanceof Date) {
    return value;
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactLogData(item, seen));
  }

  const clean: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    clean[key] = isSensitiveKey(key)
      ? "[REDACTED]"
      : redactLogData(item, seen);
  }
  return clean;
}

function sanitizeContext(context: LogContext): Record<string, unknown> {
  const sanitized = redactLogData(context);
  if (
    typeof sanitized === "object" &&
    sanitized !== null &&
    !Array.isArray(sanitized)
  ) {
    return sanitized as Record<string, unknown>;
  }
  return {};
}

export function createCorrelationId(): string {
  return randomUUID();
}

export function logEvent(
  level: LogLevel,
  message: string,
  context: LogContext = {}
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message: redactString(message),
    correlationId: context.correlationId ?? createCorrelationId(),
    ...sanitizeContext(context),
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}
