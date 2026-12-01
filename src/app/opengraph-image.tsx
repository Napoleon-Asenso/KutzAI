import { ImageResponse } from "next/og";

import { getBrandColor } from "@/lib/seo/brand-tokens";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE } from "@/lib/seo/site";

export const alt = `${SITE_NAME} — ${SITE_TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  const primary = getBrandColor("--primitives-color-key-primary");
  const secondary = getBrandColor("--primitives-color-key-secondary");
  const tertiary = getBrandColor("--primitives-color-key-tertiary");
  const onPrimary = getBrandColor("--primitives-color-primary-99");

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px",
        background: `linear-gradient(135deg, ${tertiary} 0%, ${primary} 52%, ${secondary} 100%)`,
        color: onPrimary,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
        <div
          style={{
            width: "84px",
            height: "84px",
            borderRadius: "22px",
            background: onPrimary,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            padding: "20px",
            gap: "9px",
          }}
        >
          <div style={{ width: "44px", height: "7px", borderRadius: "4px", background: primary }} />
          <div style={{ width: "32px", height: "7px", borderRadius: "4px", background: secondary }} />
          <div style={{ width: "20px", height: "7px", borderRadius: "4px", background: tertiary }} />
        </div>
        <div style={{ fontSize: "42px", fontWeight: 700, letterSpacing: "-1px" }}>
          {SITE_NAME}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "940px" }}>
        <div style={{ fontSize: "72px", lineHeight: 1.05, fontWeight: 700, letterSpacing: "-3px" }}>
          {SITE_TAGLINE}
        </div>
        <div style={{ fontSize: "30px", lineHeight: 1.3, opacity: 0.92 }}>
          {SITE_DESCRIPTION}
        </div>
      </div>
    </div>,
    size,
  );
}
