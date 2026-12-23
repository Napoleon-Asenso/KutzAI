import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: "../.env" });

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  CLOUDFLARE_R2_ACCESS_KEY_ID: z.string().optional().default(""),
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: z.string().optional().default(""),
  CLOUDFLARE_R2_BUCKET_NAME: z.string().optional().default(""),
  CLOUDFLARE_R2_ENDPOINT: z.string().optional().default(""),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid server environment configuration: ${issues}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}
