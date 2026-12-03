import "server-only";
import { randomBytes } from "node:crypto";

export const EMAIL_VERIFICATION_CODE_LENGTH = 4;
export const EMAIL_VERIFICATION_CODE_RANGE = 10 ** EMAIL_VERIFICATION_CODE_LENGTH;

const UINT32_RANGE = 0x1_0000_0000;
const ACCEPTED_RANGE =
  UINT32_RANGE - (UINT32_RANGE % EMAIL_VERIFICATION_CODE_RANGE);

/**
 * Derives a uniformly distributed 4-digit code from 32 cryptographically
 * random bytes. Values in the biased tail are rejected and regenerated.
 */
export function generateEmailVerificationCode(): string {
  let value = 0;
  do {
    value = randomBytes(32).readUInt32BE(0);
  } while (value >= ACCEPTED_RANGE);

  return (value % EMAIL_VERIFICATION_CODE_RANGE)
    .toString()
    .padStart(EMAIL_VERIFICATION_CODE_LENGTH, "0");
}
