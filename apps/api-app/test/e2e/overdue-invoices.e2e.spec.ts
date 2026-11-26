import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { withGateway } from '../support/gateway-headers';

// Mesma cadeia dos demais e2e admin: GatewayContextGuard (exige x-tenant-id) ->
// RolesGuard (exige mjv-admin). x-app-roles/x-tenant-id SÃO a fonte de autorização
// (o gateway é quem barra forja; aqui são confiados).
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';

describe('GET /admin/overdue-invoices (paginação + autorização) over HTTP', () => {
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
    const res = await withGateway(request(app.getHttpServer()).get('/admin/overdue-invoices'));
    expect(res.status).toBe(401);
  });

  it('com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/overdue-invoices')).set(
      TENANT,
      't1'
    );
    expect(res.status).toBe(403);
  });

  it('x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/overdue-invoices'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(403);
  });

  it('mjv-admin page=1&limit=10 -> 200 com 10 itens, total 14', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get('/admin/overdue-invoices?page=1&limit=10')
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.total).toBe(14);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(10);
    // shape do item (OverdueInvoiceGlobal em camelCase)
    expect(res.body.data[0]).toMatchObject({
      id: expect.any(String),
      tenantId: expect.any(String),
      tenantName: expect.any(String),
      amountBrl: expect.any(Number),
      dueDate: expect.any(String),
      daysOverdue: expect.any(Number),
    });
  });

  it('mjv-admin page=2 -> 4 itens restantes', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get('/admin/overdue-invoices?page=2&limit=10')
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(4);
    expect(res.body.total).toBe(14);
  });

  it('mjv-admin sem query -> defaults page=1, limit=10', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/overdue-invoices'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(10);
    expect(res.body.data).toHaveLength(10);
  });

  it('mjv-admin limit inválido (>100) -> 422 VALIDATION_ERROR', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get('/admin/overdue-invoices?limit=101')
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});
