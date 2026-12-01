import "server-only";

import type { Metadata } from "next";

import {
  absoluteUrl,
  getSiteUrl,
  SITE_DESCRIPTION,
  SITE_NAME,
} from "@/lib/seo/site";

const DEFAULT_KEYWORDS = [
  "fluxAi",
  "AI video clipping",
  "podcast clips",
  "video transcripts",
  "9:16 captioned clips",
  "cut lists",
  "show notes",
  "docx deliverables",
];

type SeoPageMetadataInput = {
  title: string;
  description?: string;
  path: string;
  indexable?: boolean;
  keywords?: string[];
};

export function buildSeoMetadata({
  title,
  description = SITE_DESCRIPTION,
  path,
  indexable = true,
  keywords = DEFAULT_KEYWORDS,
}: SeoPageMetadataInput): Metadata {
  const canonical = absoluteUrl(path);

  return {
    metadataBase: getSiteUrl(),
    title,
    description,
    applicationName: SITE_NAME,
    category: "Multimedia",
    keywords,
    alternates: { canonical },
    openGraph: {
      type: "website",
      url: canonical,
      title,
      description,
      siteName: SITE_NAME,
      locale: "en_US",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
    robots: indexable
      ? {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-snippet": -1,
            "max-image-preview": "large",
            "max-video-preview": -1,
          },
        }
      : {
          index: false,
          follow: false,
          googleBot: {
            index: false,
            follow: false,
          },
        },
  };
}
