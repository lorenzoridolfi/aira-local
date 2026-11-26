import { Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { env } from '../../config/env';
import { MAILER_PORT } from '../../config/constants';
import { SesMailerClient } from './ses-mailer.client';

@Module({
  providers: [
    {
      provide: 'MAIL_TRANSPORTER',
      useFactory: () =>
        nodemailer.createTransport({
          host: env.SES_SMTP_HOST,
          port: env.SES_SMTP_PORT,
          secure: false,
          auth: {
            user: env.SES_SMTP_USER,
            pass: env.SES_SMTP_PASS,
          },
        }),
    },
    {
      provide: MAILER_PORT,
      useClass: SesMailerClient,
    },
  ],
  exports: [MAILER_PORT],
})
export class MailerModule {}
