import "server-only";
import { randomBytes } from "node:crypto";

/**
 * Build a unique, URL-safe workspace slug. The random suffix keeps two people
 * who pick the same first name from colliding on the unique slug index.
 */
export function buildWorkspaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = randomBytes(4).toString("hex");
  return `${base || "workspace"}-${suffix}`;
}
