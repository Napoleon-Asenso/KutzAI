import "server-only";

import tokens from "@tokens/tokens.json";

type BrandToken = keyof typeof tokens.tokens;

export function getBrandColor(token: BrandToken): string {
  const modes = tokens.tokens[token].modes;
  const value = "default" in modes ? modes.default : undefined;

  if (typeof value !== "string" || !value.startsWith("#")) {
    throw new Error(`Brand token ${token} is not a default color value.`);
  }

  return value;
}
