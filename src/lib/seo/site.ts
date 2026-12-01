import "server-only";

import { getServerEnv } from "@/lib/config/env";

export const SITE_NAME = "fluxAi";
export const SITE_TAGLINE =
  "Long-form media and documents to publish-ready clips";
export const SITE_DESCRIPTION =
  "Turn long-form videos, podcasts, and documents into transcripts, cut lists, 9:16 captioned clips, and structured .docx deliverables.";

export function getSiteUrl(): URL {
  const siteUrl = new URL(getServerEnv().APP_URL);
  siteUrl.search = "";
  siteUrl.hash = "";
  return siteUrl;
}

export function absoluteUrl(path: string): string {
  if (!path.startsWith("/")) {
    throw new Error("SEO paths must start with '/'.");
  }

  return new URL(path, getSiteUrl()).toString();
}
