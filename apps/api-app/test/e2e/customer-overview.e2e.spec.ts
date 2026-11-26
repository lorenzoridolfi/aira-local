import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// Mesma cadeia dos demais e2e admin: GatewayContextGuard (exige x-tenant-id) ->
// RolesGuard (exige mjv-admin ou mjv-member). x-app-roles/x-tenant-id SÃO a fonte
// de autorização (o gateway é quem barra forja; aqui são confiados).
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';

const NONEXISTENT_CUSTOMER_ID = '00000000-0000-0000-0000-000000000001';

describe('GET /admin/customers/:customerId/overview (autorização + 404) over HTTP', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useLogger(false);
    app.useGlobalFilters(new DomainExceptionFilter());
    app.use(json({ limit: '1mb' }));
    app.use(urlencoded({ extended: true, limit: '1mb' }));

    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('sem x-tenant-id -> 401', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/admin/customers/${NONEXISTENT_CUSTOMER_ID}/overview`)
    );
    expect(res.status).toBe(401);
  });

  it('com tenant e x-app-roles=customer-admin -> 403', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/admin/customers/${NONEXISTENT_CUSTOMER_ID}/overview`)
    )
      .set(TENANT, 't1')
      .set(ROLES, 'customer-admin');
    expect(res.status).toBe(403);
  });

  it('com tenant e x-app-roles=mjv-admin + customer inexistente -> 404 CUSTOMER_NOT_FOUND', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/admin/customers/${NONEXISTENT_CUSTOMER_ID}/overview`)
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('CUSTOMER_NOT_FOUND');
  });
});
