import { randomUUID } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface SendEmailParams {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: EmailAttachment[];
}

export interface SendEmailResult {
  messageId: string;
}

export interface SentEmailRecord extends SendEmailParams {
  messageId: string;
  from: string;
  sentAt: Date;
}

/**
 * Contrato de envio de e-mails transacionais (entrega digital de caricaturas).
 */
export interface EmailProvider {
  send(params: SendEmailParams): Promise<SendEmailResult>;
}

/**
 * Provedor em memória para desenvolvimento offline e testes determinísticos.
 */
export class MockEmailProvider implements EmailProvider {
  private readonly sentEmails: SentEmailRecord[] = [];
  private readonly fromAddress: string;

  constructor(options?: { fromAddress?: string }) {
    this.fromAddress =
      options?.fromAddress ?? process.env.SMTP_FROM ?? 'FestaToon <no-reply@festatoon.local>';
  }

  async send(params: SendEmailParams): Promise<SendEmailResult> {
    const messageId = `<mock-${randomUUID()}@festatoon.local>`;
    this.sentEmails.push({
      ...params,
      messageId,
      from: this.fromAddress,
      sentAt: new Date(),
    });
    return { messageId };
  }

  getSentEmails(): SentEmailRecord[] {
    return [...this.sentEmails];
  }

  clear(): void {
    this.sentEmails.length = 0;
  }
}

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user?: string;
  pass?: string;
}

/**
 * Provedor SMTP real via Nodemailer (compatível com Mailpit em desenvolvimento e provedores SMTP em produção).
 */
export class SmtpEmailProvider implements EmailProvider {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: SmtpEmailConfig) {
    this.from = config.from;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(config.user && config.pass
        ? {
            auth: {
              user: config.user,
              pass: config.pass,
            },
          }
        : {}),
    });
  }

  async send(params: SendEmailParams): Promise<SendEmailResult> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
      attachments: params.attachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachment.content,
        contentType: attachment.contentType,
      })),
    });

    return {
      messageId: info.messageId,
    };
  }
}

/**
 * Seleciona o provedor de e-mail por variável de ambiente (SMTP/Mailpit ou Mock).
 */
export function createEmailProviderFromEnv(): EmailProvider {
  if (process.env.EMAIL_PROVIDER === 'smtp') {
    const port = Number(process.env.SMTP_PORT);
    return new SmtpEmailProvider({
      host: process.env.SMTP_HOST ?? 'localhost',
      port: Number.isFinite(port) && port > 0 ? port : 1025,
      secure: process.env.SMTP_SECURE === 'true',
      from: process.env.SMTP_FROM ?? 'FestaToon <no-reply@festatoon.local>',
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    });
  }

  return new MockEmailProvider();
}
