import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// /workspaces deixou de ser @Public: exige x-tenant-id (GatewayContextGuard) e
// uma das 4 roles (RolesGuard). ARP-04 / ARP-02.
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';
// tenant precisa ser UUID válido para a query de workspaces (coluna UUID).
const TENANT_ID = '00000000-0000-0000-0000-000000000000';

describe('Workspaces guards (RBAC) over HTTP', () => {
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

  it('GET /workspaces sem x-tenant-id -> 401', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/workspaces'));
    expect(res.status).toBe(401);
  });

  it('GET /workspaces com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/workspaces')).set(
      TENANT,
      TENANT_ID
    );
    expect(res.status).toBe(403);
  });

  it('GET /workspaces com x-app-roles=customer-member -> 200', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/workspaces'))
      .set(TENANT, TENANT_ID)
      .set(ROLES, 'customer-member');
    expect(res.status).toBe(200);
  });
});
