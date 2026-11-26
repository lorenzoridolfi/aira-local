import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionCycle } from '../../domain/subscription-cycle/subscription-cycle.entity';
import type {
  SubscriptionCycleRepository,
  FindMjvUsersFilter,
  PaginatedMjvUsers,
} from '../../domain/subscription-cycle/subscription-cycle.repository';
import type { SubscriptionCycleProps } from '../../domain/subscription-cycle/subscription-cycle.entity';
import type { InternalUsageMonth } from '../../domain/internal-usage/internal-usage';

const MJV_ROLES = ['mjv-admin', 'mjv-member'];

const PT_BR_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function toMonthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function toMonthLabel(key: string): string {
  const [year, month] = key.split('-');
  return `${PT_BR_MONTHS[Number(month) - 1]}/${year}`;
}

@Injectable()
export class PrismaSubscriptionCycleRepository implements SubscriptionCycleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInternalUsageRecentMonths(limit: number): Promise<InternalUsageMonth[]> {
    const rows = await this.prisma.subscriptionCycle.findMany({
      orderBy: { createdAt: 'desc' },
      select: { totalTokens: true, totalPersonas: true, totalInterviews: true, createdAt: true },
    });

    const byMonth = new Map<string, { tokens: number; personas: number; interviews: number }>();

    for (const row of rows) {
      const key = toMonthKey(row.createdAt);
      const entry = byMonth.get(key) ?? { tokens: 0, personas: 0, interviews: 0 };
      entry.tokens += row.totalTokens;
      entry.personas += row.totalPersonas;
      entry.interviews += row.totalInterviews;
      byMonth.set(key, entry);
    }

    return [...byMonth.keys()]
      .sort((a, b) => b.localeCompare(a))
      .slice(0, limit)
      .map((key) => {
        const v = byMonth.get(key)!;
        return { month: toMonthLabel(key), tokens: v.tokens, costBrl: 0, personas: v.personas, interviews: v.interviews };
      });
  }

  async findById(id: string): Promise<SubscriptionCycle | null> {
    const row = await this.prisma.subscriptionCycle.findUnique({ where: { id } });
    if (!row) return null;
    return SubscriptionCycle.reconstitute(this.toProps(row));
  }

  async findByTenantId(tenantId: string): Promise<SubscriptionCycle[]> {
    const rows = await this.prisma.subscriptionCycle.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => SubscriptionCycle.reconstitute(this.toProps(r)));
  }

  async findByMjvUserId(mjvUserId: string): Promise<SubscriptionCycle[]> {
    const rows = await this.prisma.subscriptionCycle.findMany({
      where: {
        tenant: {
          mjvAssignments: { some: { mjvUserId } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => SubscriptionCycle.reconstitute(this.toProps(r)));
  }

  async findMjvUsers(filter: FindMjvUsersFilter): Promise<PaginatedMjvUsers> {
    const where: Prisma.UserWhereInput = {
      appRole: { in: MJV_ROLES },
      mjvAssignments: {
        some: {
          customer: { subscriptionCycles: { some: {} } },
        },
      },
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      data: rows.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        appRole: r.appRole,
        createdAt: r.createdAt,
        lastAccessAt: r.lastAccessAt ?? null,
      })),
      total,
    };
  }

  async save(cycle: SubscriptionCycle): Promise<void> {
    const p = cycle.toProps();
    await this.prisma.subscriptionCycle.upsert({
      where: { id: p.id },
      create: {
        id: p.id,
        tenantId: p.tenantId,
        planId: p.planId,
        createdById: p.createdById,
        totalMembers: p.totalMembers,
        totalTokens: p.totalTokens,
        storage: p.storage,
        renewalDate: p.renewalDate,
        paymentType: p.paymentType,
        totalPersonas: p.totalPersonas,
        totalInterviews: p.totalInterviews,
      },
      update: {
        planId: p.planId,
        totalMembers: p.totalMembers,
        totalTokens: p.totalTokens,
        storage: p.storage,
        renewalDate: p.renewalDate,
        paymentType: p.paymentType,
        totalPersonas: p.totalPersonas,
        totalInterviews: p.totalInterviews,
      },
    });
  }

  private toProps(row: {
    id: string;
    tenantId: string;
    planId: string;
    createdById: string | null;
    totalMembers: number;
    totalTokens: number;
    storage: number;
    renewalDate: Date;
    paymentType: string;
    totalPersonas: number;
    totalInterviews: number;
    createdAt: Date;
    updatedAt: Date;
  }): SubscriptionCycleProps {
    return {
      id: row.id,
      tenantId: row.tenantId,
      planId: row.planId,
      createdById: row.createdById,
      totalMembers: row.totalMembers,
      totalTokens: row.totalTokens,
      storage: row.storage,
      renewalDate: row.renewalDate,
      paymentType: row.paymentType,
      totalPersonas: row.totalPersonas,
      totalInterviews: row.totalInterviews,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
