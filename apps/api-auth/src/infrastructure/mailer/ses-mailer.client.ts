import { Inject, Injectable, Logger } from '@nestjs/common';
import { Transporter } from 'nodemailer';
import { env } from '../../config/env';
import type { IMailerPort } from '../../domain/ports/mailer.port';

@Injectable()
export class SesMailerClient implements IMailerPort {
  private readonly logger = new Logger(SesMailerClient.name);

  constructor(@Inject('MAIL_TRANSPORTER') private readonly transporter: Transporter) {}

  async sendPasswordResetEmail(to: string, resetLink: string): Promise<void> {
    if (!env.SES_SMTP_USER || !env.SES_SMTP_PASS) {
      throw new Error('SMTP is not configured in this installation');
    }
    const textBody =
      `Você solicitou a redefinição de senha da sua conta Flint.\n\n` +
      `Acesse o link abaixo para criar uma nova senha (válido por 30 minutos):\n\n` +
      `${resetLink}\n\n` +
      `Se não foi você, ignore este e-mail.`;

    const htmlBody =
      `<p>Você solicitou a redefinição de senha da sua conta Flint.</p>` +
      `<p>Clique no link abaixo para criar uma nova senha (válido por 30 minutos):</p>` +
      `<p><a href="${resetLink}">${resetLink}</a></p>` +
      `<p>Se não foi você, ignore este e-mail.</p>`;

    const maskedTo = maskEmail(to);

    try {
      await this.transporter.sendMail({
        from: env.SES_FROM_EMAIL,
        to,
        subject: 'Redefinição de senha — Flint',
        text: textBody,
        html: htmlBody,
      });
      this.logger.log({ event: 'email.sent', type: 'password-reset', to: maskedTo });
    } catch (err) {
      this.logger.error({ event: 'email.failed', type: 'password-reset', to: maskedTo, error: (err as Error).message });
      throw err;
    }
  }
}

function maskEmail(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 1) return '***';
  return `${email[0]}***${email.slice(atIndex)}`;
}
