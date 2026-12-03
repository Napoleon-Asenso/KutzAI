export interface PasswordResetEmailContent {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildPasswordResetEmail(
  resetUrl: string,
  expiresMinutes: number
): PasswordResetEmailContent {
  const safeUrl = escapeHtml(resetUrl);

  return {
    subject: "Reset your fluxAi password",
    text: [
      "We received a request to reset your fluxAi password.",
      "",
      `Reset it here: ${resetUrl}`,
      "",
      `This link expires in ${expiresMinutes} minutes and can be used once.`,
      "",
      "If you did not request a password reset, you can ignore this email. Your password will not change.",
      "",
      "— The fluxAi team",
    ].join("\n"),
    html: [
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1f2937;max-width:560px;">',
      "<p>We received a request to reset your fluxAi password.</p>",
      `<p><a href="${safeUrl}">Reset your password</a></p>`,
      `<p>This link expires in ${expiresMinutes} minutes and can be used once.</p>`,
      "<p>If you did not request a password reset, you can ignore this email. Your password will not change.</p>",
      "<p>— The fluxAi team</p>",
      "</div>",
    ].join(""),
  };
}
