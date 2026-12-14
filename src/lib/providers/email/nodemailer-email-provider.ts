import "server-only";
import * as tls from "node:tls";
import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider } from "./email-provider";

interface NodemailerEmailProviderOptions {
  connectionUrl: string;
  from: string;
}

/**
 * Node verifies TLS using only its bundled Mozilla roots and ignores roots in
 * the OS trust store. Networks that inspect TLS (corporate proxies, antivirus
 * mail shields) present a certificate signed by an OS-trusted root, so SMTP
 * fails with a self-signed certificate error even though browsers connect
 * fine. Trust the OS roots alongside the bundled ones, which is the same
 * anchor set browsers use, without disabling certificate verification.
 */
export function getTrustedSmtpCaCertificates(): string[] | null {
  if (typeof tls.getCACertificates !== "function") {
    return null;
  }

  try {
    return [
      ...tls.getCACertificates("bundled"),
      ...tls.getCACertificates("system"),
    ];
  } catch {
    return null;
  }
}

export class NodemailerEmailProvider implements EmailProvider {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(options: NodemailerEmailProviderOptions) {
    if (!/^smtps?:\/\//i.test(options.connectionUrl)) {
      throw new Error(
        "EMAIL_API_KEY must be an smtp:// or smtps:// connection URL."
      );
    }

    const caCertificates = getTrustedSmtpCaCertificates();
    this.transporter = nodemailer.createTransport({
      url: options.connectionUrl,
      ...(caCertificates ? { tls: { ca: caCertificates } } : {}),
    });
    this.from = options.from;
  }

  async send(message: EmailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}
