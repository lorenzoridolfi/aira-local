// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { createTestApp } from '../helpers/app-factory';
import { PasswordService } from '../../../src/infrastructure/users/password.service';

// Tenant dedicado para isolar os dados deste suite (cleanup via cascade)
const TENANT_ID = '22222222-2222-2222-2222-222222222222';
const TENANT_SLUG = 'internal-users-it';

// O middleware interno valida contra `env.INTERNAL_UPLOAD_TOKEN`, congelado no
// import a partir de `process.env` (carregado do .env.test pelo globalSetup).
const INTERNAL_TOKEN =
  process.env.INTERNAL_UPLOAD_TOKEN ?? 'dev-internal-token-change-me-please';

const CORRECT_PASSWORD = 's3nha-correta-forte';
const WRONG_PASSWORD = 's3nha-errada';

const ACTIVE_EMAIL = 'active.user@internal-users-it.example';
const NO_HASH_EMAIL = 'nohash.user@internal-users-it.example';

describe('Internal users endpoints (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  const activeUserId = randomUUID();
  const noHashUserId = randomUUID();

  beforeAll(async () => {
    app = await createTestApp();
    // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });

    // Limpeza defensiva caso reste estado de execução anterior
    await prisma.user.deleteMany({ where: { tenantId: TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });

    await prisma.tenant.create({
      data: { id: TENANT_ID, name: 'Internal Users IT', slug: TENANT_SLUG },
    });

    const passwordHash = await new PasswordService().hash(CORRECT_PASSWORD);

    await prisma.user.create({
      data: {
        id: activeUserId,
        tenantId: TENANT_ID,
        email: ACTIVE_EMAIL,
        name: 'Active User',
        appRole: 'mjv-member',
        status: 'active',
        passwordHash,
      },
    });

    // Usuário sem passwordHash → verify-credentials sempre inválido
    await prisma.user.create({
      data: {
        id: noHashUserId,
        tenantId: TENANT_ID,
        email: NO_HASH_EMAIL,
        name: 'No Hash User',
        appRole: 'mjv-member',
        status: 'active',
        passwordHash: null,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { tenantId: TENANT_ID } });
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /internal/users/verify-credentials', () => {
    it('200 valid:true + user (sem passwordHash) quando a senha está correta', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/users/verify-credentials')
        .set('x-internal-token', INTERNAL_TOKEN)
        .send({ email: ACTIVE_EMAIL, password: CORRECT_PASSWORD })
        .expect(200);

      expect(res.body.valid).toBe(true);
      expect(res.body.user).toMatchObject({
        id: activeUserId,
        email: ACTIVE_EMAIL,
        name: 'Active User',
        appRole: 'mjv-member',
        tenantId: TENANT_ID,
        status: 'active',
      });
      // NUNCA deve vazar o hash da senha
      expect(res.body.user).not.toHaveProperty('passwordHash');
    });

    it('200 valid:false quando a senha está errada', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/users/verify-credentials')
        .set('x-internal-token', INTERNAL_TOKEN)
        .send({ email: ACTIVE_EMAIL, password: WRONG_PASSWORD })
        .expect(200);

      expect(res.body.valid).toBe(false);
      expect(res.body.user).toBeUndefined();
    });

    it('200 valid:false quando o usuário não tem passwordHash', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/users/verify-credentials')
        .set('x-internal-token', INTERNAL_TOKEN)
        .send({ email: NO_HASH_EMAIL, password: CORRECT_PASSWORD })
        .expect(200);

      expect(res.body.valid).toBe(false);
    });

    it('200 valid:false quando o usuário não existe', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/users/verify-credentials')
        .set('x-internal-token', INTERNAL_TOKEN)
        .send({ email: 'inexistente@internal-users-it.example', password: CORRECT_PASSWORD })
        .expect(200);

      expect(res.body.valid).toBe(false);
    });

    it('401/403 sem x-internal-token', async () => {
      const res = await request(app.getHttpServer())
        .post('/internal/users/verify-credentials')
        .send({ email: ACTIVE_EMAIL, password: CORRECT_PASSWORD });

      expect([401, 403]).toContain(res.status);
    });
  });

  describe('GET /internal/users/by-email', () => {
    it('200 retorna AppUser (sem passwordHash)', async () => {
      const res = await request(app.getHttpServer())
        .get('/internal/users/by-email')
        .query({ email: ACTIVE_EMAIL })
        .set('x-internal-token', INTERNAL_TOKEN)
        .expect(200);

      expect(res.body).toMatchObject({
        id: activeUserId,
        email: ACTIVE_EMAIL,
        name: 'Active User',
        appRole: 'mjv-member',
        tenantId: TENANT_ID,
        status: 'active',
      });
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('404 quando o usuário não existe', async () => {
      const res = await request(app.getHttpServer())
        .get('/internal/users/by-email')
        .query({ email: 'inexistente@internal-users-it.example' })
        .set('x-internal-token', INTERNAL_TOKEN);

      expect(res.status).toBe(404);
    });

    it('401/403 sem x-internal-token', async () => {
      const res = await request(app.getHttpServer())
        .get('/internal/users/by-email')
        .query({ email: ACTIVE_EMAIL });

      expect([401, 403]).toContain(res.status);
    });
  });
});
