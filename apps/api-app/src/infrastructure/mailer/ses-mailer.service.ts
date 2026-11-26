import { Inject, Injectable, Logger } from '@nestjs/common';
import { Transporter } from 'nodemailer';
import type Mail from 'nodemailer/lib/mailer';
import { env } from '../../config/env';

export interface WelcomeEmailInput {
  to: string;
  subject: string;
  bodyHtml: string;
  /**
   * Alternativa em texto puro. Quando presente, a mensagem sai como
   * `multipart/alternative` com as duas versões — o cliente escolhe. Mensagem
   * só-HTML pontua contra em filtro de spam, e o convite é o e-mail que menos
   * pode cair lá.
   */
  bodyText?: string;
  /**
   * Partes MIME anexadas à mensagem. O uso é imagem INLINE: um item com `cid`
   * e `contentDisposition: 'inline'` vira a parte que um `<img src="cid:…">` do
   * `bodyHtml` referencia, e o nodemailer monta o `multipart/related` sozinho.
   *
   * Opcional de propósito — os envios que não embutem nada seguem sem tocar.
   */
  attachments?: Mail.Attachment[];
}

export const MAILER_SERVICE = 'MAILER_SERVICE';

export interface IMailerService {
  sendWelcomeEmail(input: WelcomeEmailInput): Promise<void>;
}

@Injectable()
export class SesMailerService implements IMailerService {
  private readonly logger = new Logger(SesMailerService.name);

  constructor(@Inject('MAIL_TRANSPORTER') private readonly transporter: Transporter) {}

  async sendWelcomeEmail({
    to,
    subject,
    bodyHtml,
    bodyText,
    attachments,
  }: WelcomeEmailInput): Promise<void> {
    const maskedTo = maskEmail(to);

    try {
      const result = await this.transporter.sendMail({
        from: env.SES_FROM_EMAIL,
        to,
        subject,
        html: bodyHtml,
        ...(bodyText ? { text: bodyText } : {}),
        ...(attachments?.length ? { attachments } : {}),
      });
      this.logger.log({ event: 'email.sent', type: 'welcome', to: maskedTo });
      console.log(result)
    } catch (err) {
      this.logger.error({ event: 'email.failed', type: 'welcome', to: maskedTo, error: (err as Error).message });
      console.error(`Error `, err)
      throw err;
    }
  }
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}
