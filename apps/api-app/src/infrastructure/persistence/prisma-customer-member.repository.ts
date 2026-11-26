import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerMember } from '../../domain/customer-member/customer-member.entity';
import type { CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import type { CustomerMemberProps, MemberStatus } from '../../domain/customer-member/customer-member.entity';
import { ConflictError } from '../../domain/errors/domain-error';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';

@Injectable()
export class PrismaCustomerMemberRepository implements CustomerMemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAllByTenant(tenantId: string): Promise<CustomerMember[]> {
    const rows = await this.prisma.user.findMany({
      where: { tenantId, status: { not: 'removed' } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) =>
      CustomerMember.reconstitute({
        id: r.id,
        tenantId: r.tenantId,
        email: r.email,
        name: r.name,
        appRole: r.appRole,
        status: r.status as MemberStatus,
        keycloakId: r.keycloakId ?? null,
        disabledAt: r.disabledAt ?? null,
        featureFlags: (r.featureFlags as FeatureFlag[] | null) ?? null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        lastAccessAt: r.lastAccessAt ?? null,
      } satisfies CustomerMemberProps),
    );
  }

  async findById(id: string, tenantId: string): Promise<CustomerMember | null> {
    const row = await this.prisma.user.findFirst({ where: { id, tenantId } });
    if (!row) return null;
    return CustomerMember.reconstitute({
      id: row.id,
      tenantId: row.tenantId,
      email: row.email,
      name: row.name,
      appRole: row.appRole,
      status: row.status as MemberStatus,
      keycloakId: row.keycloakId ?? null,
      disabledAt: row.disabledAt ?? null,
      featureFlags: (row.featureFlags as FeatureFlag[] | null) ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      lastAccessAt: row.lastAccessAt ?? null,
    });
  }

  async existsByEmail(email: string, tenantId: string): Promise<boolean> {
    const count = await this.prisma.user.count({ where: { tenantId, email } });
    return count > 0;
  }

  async findByEmailGlobally(email: string): Promise<{ id: string; tenantId: string } | null> {
    const row = await this.prisma.user.findFirst({ where: { email } });
    if (!row) return null;
    return { id: row.id, tenantId: row.tenantId };
  }

  async countActiveByTenant(tenantId: string): Promise<number> {
    // Só `active`. Era `{ in: ['active','pending'] }` até 11/09/2026, quando o
    // convite virou entidade própria: nenhum `User` nasce mais `pending` (o
    // convite é uma linha em `invitations`, e o aceite cria o usuário já
    // `active`), e a migration de backfill converteu os pendentes legados. O
    // `in` passou a casar um valor que não existe mais.
    return this.prisma.user.count({
      where: { tenantId, status: 'active' },
    });
  }

  async countActiveAdminsByTenant(tenantId: string): Promise<number> {
    return this.prisma.user.count({
      where: { tenantId, appRole: 'customer-admin', status: 'active' },
    });
  }

  /**
   * ⚠️ `lastAccessAt` está AUSENTE de `create` e de `update`, e isso é
   * deliberado: quem grava o último acesso é o fluxo de autenticação
   * (`UserRepository.touchLastAccess`), não a gestão de membros. Incluí-lo aqui
   * faria toda troca de papel, desativação ou mudança de feature flag
   * sobrescrever o carimbo do login — apagando o histórico da pessoa a cada
   * edição administrativa.
   */
  async save(member: CustomerMember): Promise<void> {
    const p = member.toProps();
    try {
      await this.prisma.user.upsert({
        where: { id: p.id },
        create: {
          id: p.id,
          tenantId: p.tenantId,
          email: p.email,
          name: p.name,
          appRole: p.appRole,
          status: p.status,
          keycloakId: p.keycloakId,
        },
        update: {
          name: p.name,
          appRole: p.appRole,
          status: p.status,
          keycloakId: p.keycloakId,
          disabledAt: p.disabledAt,
          featureFlags:
            p.featureFlags === null
              ? Prisma.JsonNull
              : (p.featureFlags as unknown as Prisma.InputJsonValue),
        },
      });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        const target = e.meta?.target;
        let fields: string[] = [];
        if (Array.isArray(target)) fields = target;
        else if (typeof target === 'string') fields = [target];
        if (fields.includes('keycloak_id')) {
          throw new ConflictError('Usuário já está cadastrado em outro cliente');
        }
      }
      throw e;
    }
  }
}
