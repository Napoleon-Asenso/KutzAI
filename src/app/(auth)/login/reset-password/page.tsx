import { redirect } from "next/navigation";

interface ResetPasswordPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

/**
 * The new-password step is rendered conditionally on the auth page. This route
 * stays as a permanent entry point so reset links that were already emailed
 * still work.
 */
export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps): Promise<never> {
  const rawToken = (await searchParams).token;
  const token = Array.isArray(rawToken) ? rawToken[0] : rawToken;
  const target = new URLSearchParams({ mode: "reset" });

  if (token) {
    target.set("token", token);
  }

  redirect(`/login?${target.toString()}`);
}
