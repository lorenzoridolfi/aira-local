// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

// Spec `ferramentas-so-no-tenant` (30/09/2026), FT-07 e critério de aceite 3:
// o PATCH das tools do cliente grava SÓ `tenants.tools_enabled`. Até ali ele
// cascateava para `users.feature_flags` e `mjv_customer_assignments.feature_flags`
// de todo membro e atribuição do cliente (`tenant-tools-cascade.spec.ts`, que
// este arquivo substitui, invertido).

// Tenants dedicados para isolar os dados deste suite
const CUSTOMER_TENANT_ID = '44444444-4444-4444-4444-444444444444';
const MJV_TENANT_ID = '44444444-4444-4444-4444-555555555555';
const CUSTOMER_TENANT_SLUG = 'tenant-tools-nao-cascateia-customer-it';
const MJV_TENANT_SLUG = 'tenant-tools-nao-cascateia-mjv-it';
const ADMIN_HEADERS = {
  ...gatewayHeaders(),
  'x-tenant-id': CUSTOMER_TENANT_ID,
  'x-app-roles': 'mjv-admin',
};

const ALL_ON = { personas_sinteticas: true, workspaces: true, ai_squad: true };
const ALL_OFF = { personas_sinteticas: false, workspaces: false, ai_squad: false };

// Flags pessoais DIVERGENTES do que o PATCH vai gravar no cliente, com nome
// legado e recurso no meio: a antiga cascata regravava as tools, a Quali, e
// apagava os nomes legados. Qualquer uma dessas escritas quebra a igualdade.
const FLAGS_DO_MEMBRO = [
  { name: 'ai_squad', enable: true },
  { name: 'Personas', enable: true },
  { name: 'pesquisa_quali', enable: true },
  { name: 'demo_febraban', enable: true },
];
const FLAGS_DA_ATRIBUICAO = [
  { name: 'ai_squad', enable: true },
  { name: 'workspaces', enable: false },
];

describe('PATCH /admin/customers/:id/tools — não cascateia (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let memberId: string;
  let mjvUserId: string;
  let assignmentId: string;

  const cleanup = async () => {
    await prisma.mjvCustomerAssignment.deleteMany({ where: { customerId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: MJV_TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: { in: [CUSTOMER_TENANT_ID, MJV_TENANT_ID] } } });
  };

  /** O que o PATCH não pode tocar, lido do banco. */
  const snapshot = async () => {
    const member = await prisma.user.findUniqueOrThrow({ where: { id: memberId } });
    const assignment = await prisma.mjvCustomerAssignment.findUniqueOrThrow({
      where: { id: assignmentId },
    });
    return {
      member: JSON.stringify(member.featureFlags),
      memberUpdatedAt: member.updatedAt.toISOString(),
      assignment: JSON.stringify(assignment.featureFlags),
    };
  };

  beforeAll(async () => {
    app = await createTestApp();
    // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });

    // Limpeza defensiva caso reste estado de execução anterior
    await cleanup();

    await prisma.tenant.create({
      data: {
        id: CUSTOMER_TENANT_ID,
        name: 'Tenant Tools Nao Cascateia Customer IT',
        slug: CUSTOMER_TENANT_SLUG,
      },
    });
    await prisma.tenant.create({
      data: { id: MJV_TENANT_ID, name: 'Tenant Tools Nao Cascateia MJV IT', slug: MJV_TENANT_SLUG },
    });

    memberId = randomUUID();
    await prisma.user.create({
      data: {
        id: memberId,
        tenantId: CUSTOMER_TENANT_ID,
        email: 'nao-cascateia-member@customer.com',
        name: 'Membro Nao Cascateia',
        appRole: 'customer-member',
        status: 'active',
        featureFlags: FLAGS_DO_MEMBRO,
      },
    });

    mjvUserId = randomUUID();
    await prisma.user.create({
      data: {
        id: mjvUserId,
        tenantId: MJV_TENANT_ID,
        email: 'nao-cascateia-mjvuser@mjv.com',
        name: 'MJV Nao Cascateia',
        appRole: 'mjv-member',
        status: 'active',
      },
    });

    assignmentId = randomUUID();
    await prisma.mjvCustomerAssignment.create({
      data: {
        id: assignmentId,
        mjvUserId,
        customerId: CUSTOMER_TENANT_ID,
        featureFlags: FLAGS_DA_ATRIBUICAO,
      },
    });
  });

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
    await app.close();
  });

  it('200 → desligar tudo grava tools_enabled e deixa as flags dos membros byte a byte iguais', async () => {
    const antes = await snapshot();

    const res = await request(app.getHttpServer())
      .patch(`/admin/customers/${CUSTOMER_TENANT_ID}/tools`)
      .set(ADMIN_HEADERS)
      .send({ toolsEnabled: { ...ALL_OFF, pesquisa_quali: false } })
      .expect(200);

    expect(res.body.toolsEnabled).toEqual({ ...ALL_OFF, pesquisa_quali: false });
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: CUSTOMER_TENANT_ID } });
    expect(tenant.toolsEnabled).toEqual({ ...ALL_OFF, pesquisa_quali: false });

    expect(await snapshot()).toEqual(antes);
  });

  it('200 → religar tudo também não toca nas flags dos membros', async () => {
    const antes = await snapshot();

    await request(app.getHttpServer())
      .patch(`/admin/customers/${CUSTOMER_TENANT_ID}/tools`)
      .set(ADMIN_HEADERS)
      .send({ toolsEnabled: ALL_ON })
      .expect(200);

    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: CUSTOMER_TENANT_ID } });
    // `pesquisa_quali` omitido preserva o gravado no passo anterior.
    expect(tenant.toolsEnabled).toEqual({ ...ALL_ON, pesquisa_quali: false });

    expect(await snapshot()).toEqual(antes);
  });

  it('404 → customer não encontrado', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/admin/customers/${randomUUID()}/tools`)
      .set(ADMIN_HEADERS)
      .send({ toolsEnabled: ALL_ON });

    expect(res.status).toBe(404);
  });
});
