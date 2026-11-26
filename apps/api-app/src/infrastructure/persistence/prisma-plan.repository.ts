import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Plan } from '../../domain/plan/plan.entity';
import type { PlanRepository } from '../../domain/plan/plan.repository';
import type { PlanProps } from '../../domain/plan/plan.entity';

@Injectable()
export class PrismaPlanRepository implements PlanRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<Plan[]> {
    const rows = await this.prisma.plan.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((r) =>
      Plan.reconstitute({
        id: r.id,
        name: r.name,
        seats: r.seats,
        tokens: r.tokens,
        storageGb: r.storageGb,
        trialDays: r.trialDays,
        monthlyPrice: r.monthlyPrice,
        yearlyPrice: r.yearlyPrice,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      } satisfies PlanProps),
    );
  }

  async findById(id: string): Promise<Plan | null> {
    const row = await this.prisma.plan.findUnique({ where: { id } });
    if (!row) return null;
    return Plan.reconstitute({
      id: row.id,
      name: row.name,
      seats: row.seats,
      tokens: row.tokens,
      storageGb: row.storageGb,
      trialDays: row.trialDays,
      monthlyPrice: row.monthlyPrice,
      yearlyPrice: row.yearlyPrice,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  async save(plan: Plan): Promise<void> {
    const props = plan.toProps();
    await this.prisma.plan.upsert({
      where: { id: props.id },
      create: {
        id: props.id,
        name: props.name,
        seats: props.seats,
        tokens: props.tokens,
        storageGb: props.storageGb,
        trialDays: props.trialDays,
        monthlyPrice: props.monthlyPrice,
        yearlyPrice: props.yearlyPrice,
      },
      update: {
        name: props.name,
        seats: props.seats,
        tokens: props.tokens,
        storageGb: props.storageGb,
        trialDays: props.trialDays,
        monthlyPrice: props.monthlyPrice,
        yearlyPrice: props.yearlyPrice,
      },
    });
  }
}
