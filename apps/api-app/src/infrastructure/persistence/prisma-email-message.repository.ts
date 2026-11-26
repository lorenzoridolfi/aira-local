import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { EmailMessageRepository } from '../../domain/email-template/email-message.repository';
import { EmailMessage } from '../../domain/email-template/email-message.entity';
import type { EmailLocale } from '../../domain/email-template/email-message.entity';

@Injectable()
export class PrismaEmailMessageRepository implements EmailMessageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByScenarioAndLocale(scenarioId: string, locale: string): Promise<EmailMessage | null> {
    const row = await this.prisma.emailMessage.findUnique({
      where: { scenarioId_locale: { scenarioId, locale } },
    });
    if (!row) return null;
    return EmailMessage.reconstitute({
      scenarioId: row.scenarioId,
      locale: row.locale as EmailLocale,
      subject: row.subject,
      bodyHtml: row.bodyHtml,
      ctaLabel: row.ctaLabel,
      updatedAt: row.updatedAt,
    });
  }

  async hasAnyOverride(scenarioId: string): Promise<boolean> {
    const row = await this.prisma.emailMessage.findFirst({
      where: { scenarioId },
      select: { scenarioId: true },
    });
    return row !== null;
  }

  async save(message: EmailMessage): Promise<void> {
    const props = message.toProps();
    await this.prisma.emailMessage.upsert({
      where: { scenarioId_locale: { scenarioId: props.scenarioId, locale: props.locale } },
      create: {
        scenarioId: props.scenarioId,
        locale: props.locale,
        subject: props.subject,
        bodyHtml: props.bodyHtml,
        ctaLabel: props.ctaLabel,
      },
      update: {
        subject: props.subject,
        bodyHtml: props.bodyHtml,
        ctaLabel: props.ctaLabel,
      },
    });
  }

  async delete(scenarioId: string, locale: string): Promise<void> {
    await this.prisma.emailMessage.deleteMany({ where: { scenarioId, locale } });
  }
}
