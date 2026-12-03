export interface WelcomeEmailContent {
  subject: string;
  text: string;
  html: string;
}

function firstNameOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "there";
  }
  return trimmed.split(/\s+/)[0] ?? "there";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildWelcomeEmail(name: string): WelcomeEmailContent {
  const firstName = firstNameOf(name);
  const safeFirstName = escapeHtml(firstName);

  return {
    subject: "Welcome to fluxAi",
    text: [
      `Hi ${firstName},`,
      "",
      "Welcome to fluxAi. Your account is ready.",
      "",
      "fluxAi turns long videos, podcasts, and documents into publish-ready short clips and structured deliverables.",
      "",
      "A few things you can do next:",
      "1. Verify your email with the 4-digit code we sent in a separate message.",
      "2. Create your first project.",
      "3. Choose a clip or document output and let fluxAi handle the rest.",
      "",
      "Your Free plan is active. You can upgrade at any time.",
      "",
      "If you did not create this account, you can ignore this email.",
      "",
      "— The fluxAi team",
    ].join("\n"),
    html: [
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1f2937;max-width:560px;">',
      `<p>Hi ${safeFirstName},</p>`,
      "<p><strong>Welcome to fluxAi. Your account is ready.</strong></p>",
      "<p>fluxAi turns long videos, podcasts, and documents into publish-ready short clips and structured deliverables.</p>",
      "<p>A few things you can do next:</p>",
      "<ol>",
      "<li>Verify your email with the 4-digit code we sent in a separate message.</li>",
      "<li>Create your first project.</li>",
      "<li>Choose a clip or document output and let fluxAi handle the rest.</li>",
      "</ol>",
      "<p>Your Free plan is active. You can upgrade at any time.</p>",
      "<p>If you did not create this account, you can ignore this email.</p>",
      "<p>— The fluxAi team</p>",
      "</div>",
    ].join(""),
  };
}
