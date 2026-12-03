import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider } from "./email-provider";

interface NodemailerEmailProviderOptions {
  connectionUrl: string;
  from: string;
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

    this.transporter = nodemailer.createTransport(options.connectionUrl);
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
