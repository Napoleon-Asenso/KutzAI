import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/seo/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/analytics",
        "/assets",
        "/dashboard",
        "/editor",
        "/onboarding",
        "/scheduled-posts",
        "/settings",
      ],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
