import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// /workspaces/:id/members deixou de ser @Public: exige x-tenant-id e role
// mjv-admin OU mjv-member (RolesGuard). ARP-04 / ARP-02.
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';
const TENANT_ID = '00000000-0000-0000-0000-000000000000';
const WS_ID = '11111111-1111-1111-1111-111111111111';

describe('Workspace members guards (RBAC) over HTTP', () => {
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

  it('GET members sem x-tenant-id -> 401', async () => {
    const res = await withGateway(request(app.getHttpServer()).get(`/workspaces/${WS_ID}/members`));
    expect(res.status).toBe(401);
  });

  it('GET members com customer-admin -> 403 (só mjv-admin/mjv-member)', async () => {
    const res = await withGateway(request(app.getHttpServer()).get(`/workspaces/${WS_ID}/members`))
      .set(TENANT, TENANT_ID)
      .set(ROLES, 'customer-admin');
    expect(res.status).toBe(403);
  });

  it('GET members com mjv-member -> autorizado (passa do guard; 200 ou 404 de workspace inexistente)', async () => {
    const res = await withGateway(request(app.getHttpServer()).get(`/workspaces/${WS_ID}/members`))
      .set(TENANT, TENANT_ID)
      .set(ROLES, 'mjv-member');
    // O guard liberou: a resposta NÃO é 401/403. 404 = workspace inexistente no DB de teste.
    expect([200, 404]).toContain(res.status);
  });
});
