// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

// Estas rotas são `@Roles('mjv-admin')` sob o GatewayContextGuard global: exigem a
// prova de origem do gateway, um tenant e a role. Os testes foram escritos antes
// dessas guardas e não mandavam header nenhum.
const ADMIN_HEADERS = {
  ...gatewayHeaders(),
  'x-tenant-id': '00000000-0000-0000-0000-000000000099',
  'x-app-roles': 'mjv-admin',
};

describe('Email Scenarios Controller (Integration)', () => {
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

  afterEach(async () => {
    // Limpar cenários custom criados nos testes
    await prisma.emailScenario.deleteMany({ where: { isCustom: true } });
    // Restaurar cenários estáticos que foram soft-deletados durante os testes
    await prisma.emailScenario.updateMany({
      where: { isCustom: false, deletedAt: { not: null } },
      data: { deletedAt: null, paused: false },
    });
  });

  // ETM-IT01: Listagem retorna cenários do seed
  it('GET /admin/email-scenarios → 200 com lista de cenários seed', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toMatchObject({
      id: expect.any(String),
      label: expect.any(String),
      section: expect.stringMatching(/notifications|security|billing|template/),
      paused: expect.any(Boolean),
      isCustom: expect.any(Boolean),
      hasOverride: expect.any(Boolean),
    });
  });

  // ETM-IT02: Criação de cenário custom válido
  it('POST /admin/email-scenarios com payload válido → 201, isCustom: true no banco', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .send({
        id: 'test.custom.scenario',
        label: 'Cenário de teste',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      })
      .expect(201);

    expect(res.body.id).toBe('test.custom.scenario');

    // O use case retorna apenas { id } — confirma isCustom via banco
    const inDb = await prisma.emailScenario.findUnique({
      where: { id: 'test.custom.scenario' },
    });
    expect(inDb?.isCustom).toBe(true);
  });

  // ETM-IT03: Criação com ID inválido retorna 422
  // Nota: a validação do formato do ID é feita pelo DTO Zod (ValidationError/VALIDATION_ERROR)
  // antes de chegar ao domínio — o código retornado é VALIDATION_ERROR
  it('POST /admin/email-scenarios com ID inválido → 422 VALIDATION_ERROR', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .send({
        id: 'ID Inválido!',
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      })
      .expect(422);

    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  // ETM-IT04: Criação com ID duplicado retorna 422 SCENARIO_ID_TAKEN
  it('POST /admin/email-scenarios com ID duplicado → 422 SCENARIO_ID_TAKEN', async () => {
    await request(app.getHttpServer())
      .post('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .send({
        id: 'test.dup',
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      })
      .expect(201);

    const res = await request(app.getHttpServer())
      .post('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .send({
        id: 'test.dup',
        label: 'Y',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      })
      .expect(422);

    expect(res.body.code).toBe('SCENARIO_ID_TAKEN');
  });

  // ETM-IT05: PATCH pausa cenário existente
  it('PATCH /admin/email-scenarios/:id com paused: true → 200', async () => {
    const list = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);
    const scenarioId: string = list.body[0].id;

    await request(app.getHttpServer())
      .patch(`/admin/email-scenarios/${scenarioId}`)
      .set(ADMIN_HEADERS)
      .send({ paused: true })
      .expect(200);

    const updated = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);
    const found = updated.body.find((s: { id: string }) => s.id === scenarioId);
    expect(found.paused).toBe(true);
  });

  // ETM-IT06: PATCH em cenário inexistente retorna 404 SCENARIO_NOT_FOUND
  it('PATCH /admin/email-scenarios/:id inexistente → 404', async () => {
    const res = await request(app.getHttpServer())
      .patch('/admin/email-scenarios/nao-existe-xpto-123')
      .set(ADMIN_HEADERS)
      .send({ paused: true })
      .expect(404);

    expect(res.body.code).toBe('SCENARIO_NOT_FOUND');
  });

  // ETM-IT07: DELETE em cenário estático → soft-delete, não aparece em GET
  it('DELETE /admin/email-scenarios/:id estático → 204, cenário não aparece em GET', async () => {
    const list = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);
    const staticScenario = list.body.find((s: { isCustom: boolean }) => !s.isCustom);

    await request(app.getHttpServer())
      .delete(`/admin/email-scenarios/${staticScenario.id}`)
      .set(ADMIN_HEADERS)
      .expect(204);

    const updated = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);
    const stillThere = updated.body.find((s: { id: string }) => s.id === staticScenario.id);
    expect(stillThere).toBeUndefined();
  });

  // ETM-IT08: DELETE em cenário custom → hard-delete
  it('DELETE /admin/email-scenarios/:id custom → 204, hard-delete', async () => {
    await request(app.getHttpServer())
      .post('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .send({
        id: 'test.to.delete',
        label: 'X',
        section: 'notifications',
        applicableProfiles: ['customer-admin'],
      })
      .expect(201);

    await request(app.getHttpServer())
      .delete('/admin/email-scenarios/test.to.delete')
      .set(ADMIN_HEADERS)
      .expect(204);

    const list = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(ADMIN_HEADERS)
      .expect(200);
    const found = list.body.find((s: { id: string }) => s.id === 'test.to.delete');
    expect(found).toBeUndefined();

    // Verificar hard-delete: registro não existe mais no banco
    const inDb = await prisma.emailScenario.findUnique({
      where: { id: 'test.to.delete' },
    });
    expect(inDb).toBeNull();
  });
});
