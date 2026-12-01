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

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "secret",
  "authorization",
  "cookie",
  "signedurl",
  "auth_secret",
]);

function sanitizeContext(context: LogContext): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
    } else {
      clean[key] = value;
    }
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
    message,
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
