import "server-only";
import bcrypt from "bcryptjs";

/**
 * Password hashing policy: bcrypt only, cost factor 12, unique salt per hash.
 * MD5 and SHA-256 are fast general-purpose digests and must never be used for
 * passwords.
 */
export const PASSWORD_BCRYPT_COST = 12;

/**
 * A real bcrypt hash used when an account is not found. Verifying against it
 * keeps failed-login timing close to a wrong-password failure so the response
 * does not reveal whether the email exists.
 */
export const DUMMY_PASSWORD_HASH =
  "$2b$12$a14HgFXEkrJVYkjNaWfyy.QsYLZ98vPnI0J.aPcmA8vdfxq6DYD4q";

/**
 * Hashes a plaintext password with a fresh random bcrypt salt. The salt is
 * generated per call and embedded in the returned `$2b$12$...` hash, so two
 * identical passwords never produce the same hash.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = await bcrypt.genSalt(PASSWORD_BCRYPT_COST);
  return bcrypt.hash(plainPassword, salt);
}

/** Verifies a plaintext password against a stored bcrypt hash. */
export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}
