import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// /uploads deixou de ser @Public: exige x-tenant-id e uma das 4 roles
// (RolesGuard). ARP-04 / ARP-02. Aqui validamos só a barreira do guard.
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';
const TENANT_ID = '00000000-0000-0000-0000-000000000000';

describe('Uploads guards (RBAC) over HTTP', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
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

  it('POST /uploads sem x-tenant-id -> 401', async () => {
    const res = await withGateway(request(app.getHttpServer()).post('/uploads')).send({});
    expect(res.status).toBe(401);
  });

  it('POST /uploads com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).post('/uploads'))
      .set(TENANT, TENANT_ID)
      .send({});
    expect(res.status).toBe(403);
  });

  it('POST /uploads com x-app-roles=customer-member -> autorizado (não 401/403)', async () => {
    const res = await withGateway(request(app.getHttpServer()).post('/uploads'))
      .set(TENANT, TENANT_ID)
      .set(ROLES, 'customer-member')
      .send({});
    // Passou do guard: body inválido cai em 422 (UploadValidationError), não 401/403.
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
  });
});
