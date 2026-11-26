import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MjvAssignment } from '../../domain/mjv-assignment/mjv-assignment.entity';
import type { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../domain/mjv-assignment/mjv-assignment.repository';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';

@Injectable()
export class PrismaMjvAssignmentRepository implements MjvAssignmentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]> {
    const rows = await this.prisma.mjvCustomerAssignment.findMany({
      where: { customerId },
      include: { mjvUser: true },
      orderBy: { assignedAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id,
      mjvUserId: r.mjvUserId,
      customerId: r.customerId,
      assignedAt: r.assignedAt,
      featureFlags: (r.featureFlags as FeatureFlag[] | null) ?? null,
      mjvUser: {
        id: r.mjvUser.id,
        email: r.mjvUser.email,
        name: r.mjvUser.name,
        appRole: r.mjvUser.appRole,
        status: r.mjvUser.status,
        createdAt: r.mjvUser.createdAt,
        lastAccessAt: r.mjvUser.lastAccessAt ?? null,
      },
    }));
  }

  async findAllByMjvUser(mjvUserId: string): Promise<MjvAssignment[]> {
    const rows = await this.prisma.mjvCustomerAssignment.findMany({
      where: { mjvUserId },
      orderBy: { assignedAt: 'desc' },
    });
    return rows.map((r) =>
      MjvAssignment.reconstitute({
        id: r.id,
        mjvUserId: r.mjvUserId,
        customerId: r.customerId,
        assignedAt: r.assignedAt,
        featureFlags: (r.featureFlags as FeatureFlag[] | null) ?? null,
      }),
    );
  }

  async save(assignment: MjvAssignment): Promise<void> {
    const p = assignment.toProps();
    await this.prisma.mjvCustomerAssignment.upsert({
      where: { mjvUserId_customerId: { mjvUserId: p.mjvUserId, customerId: p.customerId } },
      create: {
        id: p.id,
        mjvUserId: p.mjvUserId,
        customerId: p.customerId,
        assignedAt: p.assignedAt,
      },
      update: {
        featureFlags:
          p.featureFlags === null
            ? Prisma.JsonNull
            : (p.featureFlags as unknown as Prisma.InputJsonValue),
      },
    });
  }

  async findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null> {
    const row = await this.prisma.mjvCustomerAssignment.findFirst({ where: { mjvUserId, customerId } });
    if (!row) return null;
    return MjvAssignment.reconstitute({
      id: row.id,
      mjvUserId: row.mjvUserId,
      customerId: row.customerId,
      assignedAt: row.assignedAt,
      featureFlags: (row.featureFlags as FeatureFlag[] | null) ?? null,
    });
  }

  async existsAssignment(mjvUserId: string, customerId: string): Promise<boolean> {
    const count = await this.prisma.mjvCustomerAssignment.count({
      where: { mjvUserId, customerId },
    });
    return count > 0;
  }

  async deleteByUserAndCustomer(mjvUserId: string, customerId: string): Promise<boolean> {
    // deleteMany: o par é único (@@unique), mas `delete` lançaria P2025 quando
    // não há linha — aqui "não havia" é resposta, não exceção.
    const { count } = await this.prisma.mjvCustomerAssignment.deleteMany({
      where: { mjvUserId, customerId },
    });
    return count > 0;
  }
}
