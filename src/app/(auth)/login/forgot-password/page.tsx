import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The reset request now lives on the auth page so every credential flow shares
 * one URL, shell, CSRF rotation, and metadata surface.
 */
export default function ForgotPasswordPage(): never {
  redirect("/login?mode=reset");
}
