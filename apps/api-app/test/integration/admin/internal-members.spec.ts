// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

// Tenant dedicado para isolar os dados deste suite (cleanup via cascade)
const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const TENANT_SLUG = 'internal-members-it';
const ADMIN_HEADERS = { ...gatewayHeaders(), 'x-tenant-id': TENANT_ID, 'x-app-roles': 'mjv-admin' };

// 12 admins + 3 members = 15 internal members (>10 para exercitar paginação)
const ADMIN_COUNT = 12;
const MEMBER_COUNT = 3;
const TOTAL_INTERNAL = ADMIN_COUNT + MEMBER_COUNT;

describe('GET /admin/members/internals (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  beforeAll(async () => {
    app = await createTestApp();
    // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });

    // Limpeza defensiva caso reste estado de execução anterior
    await prisma.user.deleteMany({ where: { tenantId: TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });

    await prisma.tenant.create({
      data: { id: TENANT_ID, name: 'Internal Members IT', slug: TENANT_SLUG },
    });

    const users = [
      ...Array.from({ length: ADMIN_COUNT }, (_, i) => ({
        id: randomUUID(),
        tenantId: TENANT_ID,
        email: `admin${i}@mjv.com`,
        name: `Admin ${String(i).padStart(2, '0')}`,
        appRole: 'mjv-admin',
      })),
      ...Array.from({ length: MEMBER_COUNT }, (_, i) => ({
        id: randomUUID(),
        tenantId: TENANT_ID,
        email: `member${i}@mjv.com`,
        name: `Member ${String(i).padStart(2, '0')}`,
        appRole: 'mjv-member',
      })),
    ];
    // Um nome distinto e case-misto para exercitar o filtro de busca
    users[0]!.name = 'Zelda Searchable';

    await prisma.user.createMany({ data: users });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { tenantId: TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });
    await prisma.$disconnect();
    await app.close();
  });

  it('200 → retorna envelope { data, total, page, limit } respeitando o limit default (10)', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/members/internals')
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body).toHaveProperty('data');
    expect(res.body).toHaveProperty('total');
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(10);
    expect(Array.isArray(res.body.data)).toBe(true);
    // No máximo 10 itens por página (limit default)
    expect(res.body.data.length).toBe(10);
    // total reflete todos os membros internos do tenant
    expect(res.body.total).toBe(TOTAL_INTERNAL);
  });

  it('403 quando o chamador não possui a role mjv-admin', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/members/internals')
      .set({ ...gatewayHeaders(), 'x-tenant-id': TENANT_ID, 'x-app-roles': 'customer-admin' });

    expect(res.status).toBe(403);
  });

  // ValidationError → 422 é o contrato estabelecido neste codebase (ver
  // domain/errors/domain-error.ts: ValidationError.httpStatus = 422). O DTO rejeita
  // role fora de 'admin'|'member', resultando em 4xx de validação.
  it('422 quando role é inválido (?role=owner)', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/members/internals?role=owner')
      .set(ADMIN_HEADERS);

    expect(res.status).toBe(422);
  });

  it('filtro ?role=admin retorna apenas mjv-admin', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/members/internals?role=admin&limit=100')
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.total).toBe(ADMIN_COUNT);
    expect(res.body.data.every((m: { appRole: string }) => m.appRole === 'mjv-admin')).toBe(true);
  });

  it('filtro ?search=<name> filtra por nome (case-insensitive)', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/members/internals?search=zelda')
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.total).toBe(1);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('Zelda Searchable');
  });
});
