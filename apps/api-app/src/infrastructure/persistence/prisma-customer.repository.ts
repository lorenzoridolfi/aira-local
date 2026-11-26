import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerAccount } from '../../domain/customer/customer-account.entity';
import type { CustomerAccountRepository } from '../../domain/customer/customer-account.repository';
import type { CustomerAccountProps, CustomerAddress, CustomerStatus } from '../../domain/customer/customer-account.entity';
import type { TenantToolsSettings } from '../../domain/shared/tenant-tools.types';
import type { TenantCapacityLimits } from '../../domain/shared/tenant-capacity.types';

// Mapeia um campo JSON opcional para o input do Prisma: undefined (não altera),
// null (Prisma.JsonNull) ou o próprio valor.
function toPrismaJsonInput(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.JsonNull;
  return value as Prisma.InputJsonValue;
}

@Injectable()
export class PrismaCustomerRepository implements CustomerAccountRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<CustomerAccount[]> {
    const rows = await this.prisma.tenant.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { users: true } },
        plan: { select: { seats: true } },
      },
    });
    return rows.map((r) =>
      CustomerAccount.reconstitute({
        id: r.id,
        name: r.name,
        slug: r.slug,
        status: r.status as CustomerStatus,
        planId: r.planId,
        disabledAt: r.disabledAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        memberCount: r._count.users,
        seatsLimit: r.plan?.seats ?? null,
        legalName: r.legalName,
        tradeName: r.tradeName,
        cnpj: r.cnpj,
        contactEmail: r.contactEmail,
        phone: r.phone,
        website: r.website,
        address: r.address as CustomerAddress | null,
        toolsEnabled: (r.toolsEnabled as TenantToolsSettings | null) ?? null,
        capacityLimits: (r.capacityLimits as TenantCapacityLimits | null) ?? null,
      } satisfies CustomerAccountProps),
    );
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    // O excluído não existe para quem pede pelo id: overview, plano e tools dão 404.
    const row = await this.prisma.tenant.findFirst({
      where: { id, deletedAt: null },
      include: { plan: { select: { seats: true } } },
    });
    if (!row) return null;
    return CustomerAccount.reconstitute({
      id: row.id,
      name: row.name,
      slug: row.slug,
      status: row.status as CustomerStatus,
      planId: row.planId,
      disabledAt: row.disabledAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      seatsLimit: row.plan?.seats ?? null,
      legalName: row.legalName,
      tradeName: row.tradeName,
      cnpj: row.cnpj,
      contactEmail: row.contactEmail,
      phone: row.phone,
      website: row.website,
      address: row.address as CustomerAddress | null,
      toolsEnabled: (row.toolsEnabled as TenantToolsSettings | null) ?? null,
      capacityLimits: (row.capacityLimits as TenantCapacityLimits | null) ?? null,
    });
  }

  /** Conta o excluído também: o slug dele segue na linha, e o índice único é do banco. */
  async existsBySlug(slug: string): Promise<boolean> {
    const row = await this.prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
    return row !== null;
  }

  async save(customer: CustomerAccount): Promise<void> {
    const props = customer.toProps();
    await this.prisma.tenant.upsert({
      where: { id: props.id },
      create: {
        id: props.id,
        name: props.name,
        slug: props.slug,
        status: props.status,
      },
      update: {
        name: props.name,
        status: props.status,
        planId: props.planId,
        disabledAt: props.disabledAt,
        legalName: props.legalName,
        tradeName: props.tradeName,
        cnpj: props.cnpj,
        contactEmail: props.contactEmail,
        phone: props.phone,
        website: props.website,
        address: toPrismaJsonInput(props.address),
        toolsEnabled: toPrismaJsonInput(props.toolsEnabled),
        capacityLimits: toPrismaJsonInput(props.capacityLimits),
      },
    });
  }

  async disableWithUsers(customerId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: customerId },
        data: { status: 'disabled', disabledAt: new Date() },
      }),
      this.prisma.user.updateMany({
        where: { tenantId: customerId },
        data: { disabledAt: new Date() },
      }),
    ]);
  }

  /* O pausar só carimba `disabledAt` nos usuários; quem o admin desativou um a um
     tem também `status: 'disabled'` (`CustomerMember.disable`) e fica como estava. */
  /* Excluir também tira o acesso de quem é do cliente, como o pausar, mas sem
     tocar no `disabledAt` de quem já estava desativado. */
  async softDeleteWithUsers(customerId: string): Promise<void> {
    const agora = new Date();
    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: customerId },
        data: { status: 'disabled', disabledAt: agora, deletedAt: agora },
      }),
      this.prisma.user.updateMany({
        where: { tenantId: customerId, disabledAt: null },
        data: { disabledAt: agora },
      }),
    ]);
  }

  async enableWithUsers(customerId: string, status: CustomerStatus): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: customerId },
        data: { status, disabledAt: null },
      }),
      this.prisma.user.updateMany({
        where: { tenantId: customerId, status: 'active' },
        data: { disabledAt: null },
      }),
    ]);
  }
}
