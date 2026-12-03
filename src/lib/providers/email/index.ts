import "server-only";
import { getServerEnv } from "@/lib/config/env";
import type { EmailProvider } from "./email-provider";
import { NodemailerEmailProvider } from "./nodemailer-email-provider";

let cachedProvider: EmailProvider | null = null;

export function getEmailProvider(): EmailProvider {
  if (cachedProvider) {
    return cachedProvider;
  }

  const env = getServerEnv();
  if (env.EMAIL_PROVIDER !== "smtp") {
    throw new Error(
      "EMAIL_PROVIDER must be set to \"smtp\" for the nodemailer email provider."
    );
  }
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    throw new Error("EMAIL_API_KEY and EMAIL_FROM must be configured.");
  }

  cachedProvider = new NodemailerEmailProvider({
    connectionUrl: env.EMAIL_API_KEY,
    from: env.EMAIL_FROM,
  });
  return cachedProvider;
}

export type { EmailMessage, EmailProvider } from "./email-provider";
