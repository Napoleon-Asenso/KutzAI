import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";

import { StructuredData } from "@/components/seo/StructuredData";
import { getBrandColor } from "@/lib/seo/brand-tokens";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE } from "@/lib/seo/site";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--primitives-font-family-inter",
  display: "swap",
});

const siteTitle = `${SITE_NAME} — ${SITE_TAGLINE}`;
const baseMetadata = buildSeoMetadata({
  title: siteTitle,
  description: SITE_DESCRIPTION,
  path: "/",
});

export const metadata: Metadata = {
  ...baseMetadata,
  title: {
    default: siteTitle,
    template: `%s | ${SITE_NAME}`,
  },
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml", sizes: "any" }],
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    {
      media: "(prefers-color-scheme: light)",
      color: getBrandColor("--primitives-color-primary-98"),
    },
    {
      media: "(prefers-color-scheme: dark)",
      color: getBrandColor("--primitives-color-neutral-6"),
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // No data-theme here on purpose: theme.css follows the browser/OS
    // color scheme, and data-theme stays available for an explicit override.
    <html lang="en" className={inter.variable}>
      <head>
        <StructuredData />
      </head>
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
