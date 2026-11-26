import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import type { InternalAuditProps } from '../../domain/internal-audit/internal-audit.entity';
import type {
  InternalAuditRepository,
  PaginatedInternalAudit,
} from '../../domain/internal-audit/internal-audit.repository';

@Injectable()
export class PrismaInternalAuditRepository implements InternalAuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(event: InternalAudit): Promise<void> {
    const p = event.toProps();
    await this.prisma.internalAudit.upsert({
      where: { id: p.id },
      create: {
        id: p.id,
        event: p.event,
        actor: p.actor,
        actorRole: p.actorRole,
        detail: p.detail,
        severity: p.severity,
        timestamp: p.timestamp,
        tenantId: p.tenantId ?? null,
      },
      update: {
        event: p.event,
        actor: p.actor,
        actorRole: p.actorRole,
        detail: p.detail,
        severity: p.severity,
        timestamp: p.timestamp,
        tenantId: p.tenantId ?? null,
      },
    });
  }

  async findPaginated(page: number, limit: number): Promise<PaginatedInternalAudit> {
    const where = { actorRole: { startsWith: 'mjv-' } };
    const [rows, total] = await Promise.all([
      this.prisma.internalAudit.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.internalAudit.count({ where }),
    ]);

    return {
      items: rows.map((r) => InternalAudit.reconstitute(this.toProps(r))),
      total,
      page,
      limit,
    };
  }

  async findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit> {
    const where = { actor: { in: actors } };
    const [rows, total] = await Promise.all([
      this.prisma.internalAudit.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.internalAudit.count({ where }),
    ]);

    return {
      items: rows.map((r) => InternalAudit.reconstitute(this.toProps(r))),
      total,
      page,
      limit,
    };
  }

  async findByTenantId(tenantId: string, page: number, limit: number): Promise<PaginatedInternalAudit> {
    const where = { tenantId };
    const [rows, total] = await Promise.all([
      this.prisma.internalAudit.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.internalAudit.count({ where }),
    ]);

    return {
      items: rows.map((r) => InternalAudit.reconstitute(this.toProps(r))),
      total,
      page,
      limit,
    };
  }

  private toProps(row: {
    id: string;
    event: string;
    actor: string;
    actorRole: string;
    detail: string | null;
    severity: string;
    timestamp: Date;
    createdAt: Date;
    tenantId: string | null;
  }): InternalAuditProps {
    return {
      id: row.id,
      event: row.event,
      actor: row.actor,
      actorRole: row.actorRole,
      detail: row.detail,
      severity: row.severity as InternalAuditProps['severity'],
      timestamp: row.timestamp,
      createdAt: row.createdAt,
      tenantId: row.tenantId ?? undefined,
    };
  }
}
