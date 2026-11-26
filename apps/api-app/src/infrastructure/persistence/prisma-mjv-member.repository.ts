import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type {
  MjvMemberRepository,
  ListInternalMembersFilter,
  PaginatedMjvMembers,
} from '../../domain/mjv-assignment/mjv-member.repository';
import type { MjvMemberProps } from '../../domain/mjv-assignment/mjv-member.types';

const MJV_ROLES = ['mjv-admin', 'mjv-member'];

@Injectable()
export class PrismaMjvMemberRepository implements MjvMemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers> {
    const where: Prisma.UserWhereInput = {
      appRole: filter.appRole ? filter.appRole : { in: MJV_ROLES },
      ...(filter.search ? { name: { contains: filter.search, mode: 'insensitive' } } : {}),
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
        status: r.status,
        createdAt: r.createdAt,
        lastAccessAt: r.lastAccessAt ?? null,
      })),
      total,
    };
  }

  async findByEmail(email: string): Promise<MjvMemberProps | null> {
    const row = await this.prisma.user.findFirst({
      where: { email, appRole: { in: MJV_ROLES } },
    });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status,
      createdAt: row.createdAt,
      lastAccessAt: row.lastAccessAt ?? null,
    };
  }

  async findById(id: string): Promise<MjvMemberProps | null> {
    const row = await this.prisma.user.findFirst({
      where: { id, appRole: { in: MJV_ROLES } },
    });
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status,
      createdAt: row.createdAt,
      lastAccessAt: row.lastAccessAt ?? null,
    };
  }

  async findKeycloakId(memberId: string): Promise<string | null> {
    const row = await this.prisma.user.findFirst({
      where: { id: memberId, appRole: { in: MJV_ROLES } },
      select: { keycloakId: true },
    });
    return row?.keycloakId ?? null;
  }

  async updateRole(id: string, role: string): Promise<MjvMemberProps> {
    const row = await this.prisma.user.update({ where: { id }, data: { appRole: role } });
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status,
      createdAt: row.createdAt,
      lastAccessAt: row.lastAccessAt ?? null,
    };
  }

  async countByRole(role: string): Promise<number> {
    return this.prisma.user.count({ where: { appRole: role } });
  }

  async disable(id: string): Promise<MjvMemberProps> {
    const row = await this.prisma.user.update({
      where: { id },
      data: { status: 'disabled', disabledAt: new Date() },
    });
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status,
      createdAt: row.createdAt,
      lastAccessAt: row.lastAccessAt ?? null,
    };
  }

  async enable(id: string): Promise<MjvMemberProps> {
    const row = await this.prisma.user.update({
      where: { id },
      data: { status: 'active', disabledAt: null },
    });
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status,
      createdAt: row.createdAt,
      lastAccessAt: row.lastAccessAt ?? null,
    };
  }
}
