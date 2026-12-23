import { randomUUID } from "node:crypto";

type LogLevel = "info" | "warn" | "error";

interface LogContext {
  correlationId?: string;
  workspaceId?: string;
  jobId?: string;
  action?: string;
  errorCode?: string;
  [key: string]: unknown;
}

const SENSITIVE_EXACT_KEYS = new Set([
  "token",
  "secret",
  "authorization",
  "cookie",
  "signedurl",
  "auth_secret",
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return SENSITIVE_EXACT_KEYS.has(normalized);
}

function redactString(value: string): string {
  return value.replace(
    /([?&](?:password|passwd|passphrase)=)[^&#\s]*/gi,
    "$1[REDACTED]"
  );
}

export function redactLogData(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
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
    clean[key] = isSensitiveKey(key) ? "[REDACTED]" : redactLogData(item, seen);
  }
  return clean;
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
    ...(Object.entries(context).reduce<Record<string, unknown>>((acc, [k, v]) => {
      acc[k] = redactLogData(v);
      return acc;
    }, {})),
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}
