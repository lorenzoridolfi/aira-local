import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// /workspaces/:id/documents deixou de ser @Public: exige x-tenant-id e uma das
// 4 roles (RolesGuard). ARP-04 / ARP-02.
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';
const TENANT_ID = '00000000-0000-0000-0000-000000000000';
const WS_ID = '11111111-1111-1111-1111-111111111111';

describe('Workspace documents guards (RBAC) over HTTP', () => {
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

  it('GET documents sem x-tenant-id -> 401', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/workspaces/${WS_ID}/documents`)
    );
    expect(res.status).toBe(401);
  });

  it('GET documents com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/workspaces/${WS_ID}/documents`)
    ).set(TENANT, TENANT_ID);
    expect(res.status).toBe(403);
  });

  it('GET documents com x-app-roles=customer-member -> autorizado (200 ou 404)', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(`/workspaces/${WS_ID}/documents`)
    )
      .set(TENANT, TENANT_ID)
      .set(ROLES, 'customer-member');
    // O guard liberou: não é 401/403.
    expect([200, 404]).toContain(res.status);
  });
});
