import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { EmailScenarioRepository } from '../../domain/email-template/email-scenario.repository';
import { EmailScenario } from '../../domain/email-template/email-scenario.entity';
import type { EmailSection, EmailProfile } from '../../domain/email-template/email-scenario.entity';

@Injectable()
export class PrismaEmailScenarioRepository implements EmailScenarioRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<EmailScenario[]> {
    const rows = await this.prisma.emailScenario.findMany({
      where: { deletedAt: null },
      orderBy: [{ section: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) =>
      EmailScenario.reconstitute({
        id: r.id,
        label: r.label,
        section: r.section as EmailSection,
        applicableProfiles: r.applicableProfiles as EmailProfile[],
        paused: r.paused,
        isCustom: r.isCustom,
        deletedAt: r.deletedAt,
      }),
    );
  }

  async findById(id: string): Promise<EmailScenario | null> {
    const row = await this.prisma.emailScenario.findUnique({ where: { id } });
    if (!row) return null;
    return EmailScenario.reconstitute({
      id: row.id,
      label: row.label,
      section: row.section as EmailSection,
      applicableProfiles: row.applicableProfiles as EmailProfile[],
      paused: row.paused,
      isCustom: row.isCustom,
      deletedAt: row.deletedAt,
    });
  }

  async existsById(id: string): Promise<boolean> {
    const row = await this.prisma.emailScenario.findFirst({
      where: { id },
      select: { id: true },
    });
    return row !== null;
  }

  async save(scenario: EmailScenario): Promise<void> {
    const props = scenario.toProps();
    await this.prisma.emailScenario.upsert({
      where: { id: props.id },
      create: {
        id: props.id,
        label: props.label,
        section: props.section,
        applicableProfiles: props.applicableProfiles,
        paused: props.paused,
        isCustom: props.isCustom,
        deletedAt: props.deletedAt,
      },
      update: {
        label: props.label,
        section: props.section,
        applicableProfiles: props.applicableProfiles,
        paused: props.paused,
        deletedAt: props.deletedAt,
      },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.emailScenario.delete({ where: { id } });
  }
}
