import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { PASSWORD_RESET_TOKEN_TTL_MS } from "./password-reset-policy";

export { PASSWORD_RESET_TOKEN_TTL_MS } from "./password-reset-policy";

export const PASSWORD_RESET_TOKEN_BYTES = 32;

export function generatePasswordResetToken(): string {
  return randomBytes(PASSWORD_RESET_TOKEN_BYTES).toString("hex");
}

export function hashPasswordResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function getPasswordResetExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + PASSWORD_RESET_TOKEN_TTL_MS);
}
