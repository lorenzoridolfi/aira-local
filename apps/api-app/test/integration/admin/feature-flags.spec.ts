// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

// Tenants dedicados para isolar os dados deste suite (cleanup via cascade)
const CUSTOMER_TENANT_ID = '22222222-2222-2222-2222-222222222222';
const MJV_TENANT_ID = '22222222-2222-2222-2222-333333333333';
const CUSTOMER_TENANT_SLUG = 'feature-flags-customer-it';
const MJV_TENANT_SLUG = 'feature-flags-mjv-it';
const ADMIN_HEADERS = {
  ...gatewayHeaders(),
  'x-tenant-id': CUSTOMER_TENANT_ID,
  'x-app-roles': 'mjv-admin',
};

describe('PATCH feature-flags endpoints (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  let customerId: string;
  let memberId: string;
  let mjvUserId: string;

  beforeAll(async () => {
    app = await createTestApp();
    // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });

    // Limpeza defensiva caso reste estado de execução anterior
    await prisma.mjvCustomerAssignment.deleteMany({ where: { customerId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: MJV_TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: { in: [CUSTOMER_TENANT_ID, MJV_TENANT_ID] } } });

    // Tenant do customer (destino das feature flags de member e mjv-assignment)
    await prisma.tenant.create({
      data: {
        id: CUSTOMER_TENANT_ID,
        name: 'Feature Flags Customer IT',
        slug: CUSTOMER_TENANT_SLUG,
      },
    });

    // Tenant MJV (onde o mjv-user vive)
    await prisma.tenant.create({
      data: { id: MJV_TENANT_ID, name: 'Feature Flags MJV IT', slug: MJV_TENANT_SLUG },
    });

    customerId = CUSTOMER_TENANT_ID;

    // Customer member (user pertencente ao customer tenant)
    memberId = randomUUID();
    await prisma.user.create({
      data: {
        id: memberId,
        tenantId: CUSTOMER_TENANT_ID,
        email: 'member@customer.com',
        name: 'Test Member',
        appRole: 'customer-member',
        status: 'active',
      },
    });

    // MJV user (user pertencente ao mjv tenant)
    mjvUserId = randomUUID();
    await prisma.user.create({
      data: {
        id: mjvUserId,
        tenantId: MJV_TENANT_ID,
        email: 'mjvuser@mjv.com',
        name: 'Test MJV User',
        appRole: 'mjv-member',
        status: 'active',
      },
    });

    // Assignment do mjv-user ao customer tenant
    await prisma.mjvCustomerAssignment.create({
      data: {
        id: randomUUID(),
        mjvUserId,
        customerId: CUSTOMER_TENANT_ID,
      },
    });
  });

  afterAll(async () => {
    await prisma.mjvCustomerAssignment.deleteMany({ where: { customerId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: CUSTOMER_TENANT_ID } });
    await prisma.user.deleteMany({ where: { tenantId: MJV_TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: { in: [CUSTOMER_TENANT_ID, MJV_TENANT_ID] } } });
    await prisma.$disconnect();
    await app.close();
  });

  // ─────────────────────────────────────────────────────────────────────────
  // CustomerMember feature flags
  // ─────────────────────────────────────────────────────────────────────────

  describe('PATCH /admin/customers/:customerId/members/:memberId/feature-flags', () => {
    it('200 → persiste flags no customer member (happy path)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/members/${memberId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({
          flags: [
            { name: 'Personas', enable: true },
            { name: 'PesquisaQuali', enable: false },
          ],
        })
        .expect(200);

      expect(res.body.featureFlags).toEqual([
        { name: 'Personas', enable: true },
        { name: 'PesquisaQuali', enable: false },
      ]);
      expect(res.body.id).toBe(memberId);
    });

    it('422 → body inválido (flags não é array)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/members/${memberId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({ flags: 'invalido' });

      expect(res.status).toBe(422);
    });

    it('404 → membro não encontrado', async () => {
      const nonExistentId = randomUUID();
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/members/${nonExistentId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({ flags: [{ name: 'Personas', enable: true }] });

      expect(res.status).toBe(404);
    });

    it('403 → sem a role requerida', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/members/${memberId}/feature-flags`)
        .set({
          ...gatewayHeaders(),
          'x-tenant-id': CUSTOMER_TENANT_ID,
          'x-app-roles': 'customer-member',
        })
        .send({ flags: [{ name: 'Personas', enable: true }] });

      expect(res.status).toBe(403);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // MjvAssignment feature flags
  // ─────────────────────────────────────────────────────────────────────────

  describe('PATCH /admin/customers/:customerId/mjv-members/:mjvUserId/feature-flags', () => {
    it('200 → persiste flags no mjv assignment (happy path)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/mjv-members/${mjvUserId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({ flags: [{ name: 'Personas', enable: true }] })
        .expect(200);

      expect(res.body.featureFlags).toEqual([{ name: 'Personas', enable: true }]);
      expect(res.body.mjvUserId).toBe(mjvUserId);
      expect(res.body.customerId).toBe(customerId);
    });

    it('422 → body inválido (flags não é array)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/mjv-members/${mjvUserId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({ flags: 'invalido' });

      expect(res.status).toBe(422);
    });

    it('404 → assignment não encontrado', async () => {
      const nonExistentId = randomUUID();
      const res = await request(app.getHttpServer())
        .patch(`/admin/customers/${customerId}/mjv-members/${nonExistentId}/feature-flags`)
        .set(ADMIN_HEADERS)
        .send({ flags: [{ name: 'Personas', enable: true }] });

      expect(res.status).toBe(404);
    });
  });
});
