// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

const SEED_SCENARIO = 'onboarding.invite.customer_admin';
const SEED_LOCALE = 'pt-BR';

// Estas rotas são `@Roles('mjv-admin')` sob o GatewayContextGuard global: exigem a
// prova de origem do gateway, um tenant e a role. Os testes foram escritos antes
// dessas guardas e não mandavam header nenhum.
const ADMIN_HEADERS = {
  ...gatewayHeaders(),
  'x-tenant-id': '00000000-0000-0000-0000-000000000099',
  'x-app-roles': 'mjv-admin',
};

describe('Email Messages Controller (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  beforeAll(async () => {
    app = await createTestApp();
    // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
    prisma = new PrismaClient({ adapter });
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  beforeEach(async () => {
    // Garantir estado limpo: remover qualquer mensagem (inclusive do seed) para o cenário usado
    // A camada de application tem os defaults em memória (scenario-defaults.ts), então DELETE não afeta o retorno default
    await prisma.emailMessage.deleteMany({
      where: { scenarioId: SEED_SCENARIO },
    });
  });

  afterEach(async () => {
    // Remover overrides criados nos testes
    await prisma.emailMessage.deleteMany({
      where: { scenarioId: SEED_SCENARIO },
    });
  });

  // ETM-IT10: GET sem override retorna template default (isDefault: true)
  it('GET /admin/email-messages sem override → isDefault: true', async () => {
    const res = await request(app.getHttpServer())
      .get(`/admin/email-messages?scenario=${SEED_SCENARIO}&locale=${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.isDefault).toBe(true);
    expect(res.body.scenarioId).toBe(SEED_SCENARIO);
    expect(res.body.locale).toBe(SEED_LOCALE);
    expect(res.body.subject).toBeDefined();
  });

  // ETM-IT09: GET com override retorna isDefault: false
  it('GET /admin/email-messages com override → isDefault: false', async () => {
    await prisma.emailMessage.create({
      data: {
        scenarioId: SEED_SCENARIO,
        locale: SEED_LOCALE,
        subject: 'Override subject',
        bodyHtml: '<p>Override</p>',
        ctaLabel: 'Override CTA',
      },
    });

    const res = await request(app.getHttpServer())
      .get(`/admin/email-messages?scenario=${SEED_SCENARIO}&locale=${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.isDefault).toBe(false);
    expect(res.body.subject).toBe('Override subject');
  });

  // ETM-IT11: PUT persiste override e GET confirma
  it('PUT /admin/email-messages → 200, persiste override', async () => {
    await request(app.getHttpServer())
      .put(`/admin/email-messages?scenario=${SEED_SCENARIO}&locale=${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .send({
        subject: 'Assunto customizado',
        bodyHtml: '<p>Corpo</p>',
        ctaLabel: 'Clique aqui',
      })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/admin/email-messages?scenario=${SEED_SCENARIO}&locale=${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.subject).toBe('Assunto customizado');
    expect(res.body.isDefault).toBe(false);
  });

  // ETM-IT12: DELETE remove override, GET volta a retornar default
  it('DELETE /admin/email-messages/:scenario/:locale remove override → 204', async () => {
    await prisma.emailMessage.create({
      data: {
        scenarioId: SEED_SCENARIO,
        locale: SEED_LOCALE,
        subject: 'Override',
        bodyHtml: '<p>Override</p>',
        ctaLabel: 'CTA',
      },
    });

    await request(app.getHttpServer())
      .delete(`/admin/email-messages/${SEED_SCENARIO}/${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(204);

    const res = await request(app.getHttpServer())
      .get(`/admin/email-messages?scenario=${SEED_SCENARIO}&locale=${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body.isDefault).toBe(true);
  });

  // ETM-IT13: DELETE sem override existente → 204 (idempotente)
  it('DELETE /admin/email-messages/:scenario/:locale sem override → 204 (idempotente)', async () => {
    await request(app.getHttpServer())
      .delete(`/admin/email-messages/${SEED_SCENARIO}/${SEED_LOCALE}`)
      .set(ADMIN_HEADERS)
      .expect(204);
  });
});
