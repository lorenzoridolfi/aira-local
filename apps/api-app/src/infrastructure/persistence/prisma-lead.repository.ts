import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { Lead } from '../../domain/lead/lead.entity';
import type { LeadRepository } from '../../domain/lead/lead.repository';

@Injectable()
export class PrismaLeadRepository implements LeadRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(lead: Lead): Promise<void> {
    const props = lead.toProps();
    await this.prisma.lead.create({
      data: {
        id: props.id,
        tenantId: props.tenantId,
        name: props.name,
        email: props.email,
        sourceType: props.sourceType,
        sessionId: props.sessionId,
        createdBySub: props.createdBySub,
        createdAt: props.createdAt,
      },
    });
  }
}
