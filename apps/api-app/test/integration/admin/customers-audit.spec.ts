// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp } from '../helpers/app-factory';
import { gatewayHeaders } from '../../support/gateway-headers';

// UUID inexistente (mas válido) — o use case retorna items: [] pois não há assignments
const CUSTOMER_ID = '00000000-0000-0000-0000-000000000001';
const ADMIN_HEADERS = {
  ...gatewayHeaders(),
  'x-tenant-id': '00000000-0000-0000-0000-000000000099',
  'x-app-roles': 'mjv-admin',
};

describe('GET /admin/customers/:customerId/audit-events (Integration)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('200 → retorna envelope { items, total, page, limit } vazio quando não há assignments', async () => {
    const res = await request(app.getHttpServer())
      .get(`/admin/customers/${CUSTOMER_ID}/audit-events`)
      .set(ADMIN_HEADERS)
      .expect(200);

    expect(res.body).toMatchObject({ items: [], total: 0, page: 1, limit: 10 });
  });

  it('422 → retorna erro quando limit=200 (acima do máximo permitido de 100)', async () => {
    const res = await request(app.getHttpServer())
      .get(`/admin/customers/${CUSTOMER_ID}/audit-events?limit=200`)
      .set(ADMIN_HEADERS);

    expect(res.status).toBe(422);
  });

  it('401 → retorna erro quando chamada sem token (sem x-tenant-id)', async () => {
    // Manda a prova de origem do gateway e NENHUM x-tenant-id: assim o 401 vem do
    // contexto de tenant ausente, que é o que este teste afirma. Sem o header o
    // teste ficaria verde pelo motivo errado (origem não confiável).
    await request(app.getHttpServer())
      .get(`/admin/customers/${CUSTOMER_ID}/audit-events`)
      .set(gatewayHeaders())
      .expect(401);
  });
});
