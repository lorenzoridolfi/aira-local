import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json, urlencoded } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { DomainExceptionFilter } from '../../src/presentation/filters/domain-exception.filter';
import { PrismaService } from '../../src/infrastructure/prisma/prisma.service';
import { withGateway } from '../support/gateway-headers';

// O api-app NÃO valida JWT: confia no contexto propagado pelo gateway via headers
// `x-tenant-id` + `x-app-roles`. Para que esses headers não possam ser forjados por
// quem bate direto no serviço, o GatewayContextGuard exige antes `x-gateway-token`
// (segredo compartilhado, `env.GATEWAY_APP_TOKEN`) — é o `withGateway()` abaixo.
// Cadeia completa: prova de origem -> tenant -> RolesGuard.
const TENANT = 'x-tenant-id';
const ROLES = 'x-app-roles';
const SUB = 'x-user-sub';

describe('Auth context chain (GatewayContextGuard -> RolesGuard) over HTTP', () => {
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

  // Rota pública (@Public): GatewayContextGuard é ignorado — sem contexto NENHUM,
  // nem prova de origem, responde 200. Por isso NÃO usa `withGateway` aqui.
  it('GET /health sem contexto -> 200', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
  });

  // Prova de origem: rota protegida SEM `x-gateway-token` -> 401, mesmo trazendo
  // tenant e role válidos. É o teste que impede a suíte de "passar" caso alguém
  // afrouxe o guard para acomodar os testes — o modo de falha que este arquivo
  // existe para pegar. Validado por mutação: trocando o 401 por 200 ele falha.
  it('GET /admin/email-scenarios sem x-gateway-token, com tenant e role -> 401', async () => {
    const res = await request(app.getHttpServer())
      .get('/admin/email-scenarios')
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(401);
  });

  // ARP-02: rota protegida sem x-tenant-id -> 401
  it('GET /admin/email-scenarios sem x-tenant-id -> 401', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/email-scenarios'));
    expect(res.status).toBe(401);
  });

  // ARP-01: com tenant mas sem x-app-roles -> roles=[] -> 403
  it('GET /admin/email-scenarios com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/email-scenarios')).set(
      TENANT,
      't1'
    );
    expect(res.status).toBe(403);
  });

  // ARP-03: mjv-member em rota mjv-admin-only -> 403
  it('GET /admin/email-scenarios com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/email-scenarios'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(403);
  });

  // ARP-03: mjv-admin -> 200
  it('GET /admin/email-scenarios com x-app-roles=mjv-admin -> 200', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/email-scenarios'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(200);
  });

  // ARP-03: mutação de customers exige mjv-admin -> mjv-member 403
  it('POST /admin/customers com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).post('/admin/customers'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member')
      .send({});
    expect(res.status).toBe(403);
  });

  // ARP-03: GET /admin/customers permitido a mjv-admin -> 200
  it('GET /admin/customers com x-app-roles=mjv-admin -> 200', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/customers'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(200);
  });

  // ARP-03 (divergência): GET /admin/customers passa a permitir mjv-member -> 200
  it('GET /admin/customers com x-app-roles=mjv-member -> 200', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/customers'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(200);
  });

  // ARP-03 (divergência): GET /admin/plans passa a NEGAR mjv-member -> 403
  it('GET /admin/plans com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/plans'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(403);
  });

  // ARP-03 (divergência): GET /admin/members/internals passa a NEGAR mjv-member -> 403
  it('GET /admin/members/internals com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/members/internals'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(403);
  });

  // USAGE-04: monitoramento de uso é mjv-admin-only -> mjv-member 403
  it('GET /admin/customers/usage com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/customers/usage'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member');
    expect(res.status).toBe(403);
  });

  // USAGE-01/04: mjv-admin -> 200 com envelope paginado { data, total, page, limit }
  it('GET /admin/customers/usage com x-app-roles=mjv-admin -> 200 + envelope', async () => {
    const res = await withGateway(request(app.getHttpServer()).get('/admin/customers/usage'))
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeLessThanOrEqual(10);
    expect(typeof res.body.total).toBe('number');
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(10);
  });

  // USAGE-08: query inválida (sort fora do enum) -> 422 (ValidationError do domínio)
  it('GET /admin/customers/usage?sort=banana -> 422', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get('/admin/customers/usage?sort=banana')
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin');
    expect(res.status).toBe(422);
  });

  // ARP-03 (divergência): customer-members agora libera customer-admin e mjv-member
  it('GET /admin/customers/:id/members com x-app-roles=customer-admin -> 200', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).get(
        '/admin/customers/00000000-0000-0000-0000-000000000000/members'
      )
    )
      .set(TENANT, 't1')
      .set(ROLES, 'customer-admin');
    expect(res.status).toBe(200);
  });

  // ROLMJV-04: PATCH role sem x-tenant-id -> 401
  it('PATCH /admin/members/internals/:id/role sem x-tenant-id -> 401', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).patch(
        '/admin/members/internals/00000000-0000-0000-0000-000000000001/role'
      )
    ).send({ role: 'mjv-member' });
    expect(res.status).toBe(401);
  });

  // ROLMJV-04: PATCH role com tenant mas sem x-app-roles -> 403
  it('PATCH /admin/members/internals/:id/role com tenant e sem x-app-roles -> 403', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).patch(
        '/admin/members/internals/00000000-0000-0000-0000-000000000001/role'
      )
    )
      .set(TENANT, 't1')
      .send({ role: 'mjv-member' });
    expect(res.status).toBe(403);
  });

  // ROLMJV-04: PATCH role com mjv-member -> 403 (somente mjv-admin pode alterar)
  it('PATCH /admin/members/internals/:id/role com x-app-roles=mjv-member -> 403', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).patch(
        '/admin/members/internals/00000000-0000-0000-0000-000000000001/role'
      )
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-member')
      .send({ role: 'mjv-admin' });
    expect(res.status).toBe(403);
  });

  // ROLMJV-02: PATCH role com role inválida -> 422 (ValidationError do DTO)
  it('PATCH /admin/members/internals/:id/role com role inválida -> 422', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).patch(
        '/admin/members/internals/00000000-0000-0000-0000-000000000001/role'
      )
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin')
      .send({ role: 'customer-admin' });
    expect(res.status).toBe(422);
  });

  // ROLMJV-03: PATCH role com mjv-admin + UUID inexistente -> 404 (MjvMemberNotFoundError)
  it('PATCH /admin/members/internals/:id/role com mjv-admin + UUID inexistente -> 404', async () => {
    const res = await withGateway(
      request(app.getHttpServer()).patch(
        '/admin/members/internals/00000000-0000-0000-0000-000000000001/role'
      )
    )
      .set(TENANT, 't1')
      .set(ROLES, 'mjv-admin')
      .send({ role: 'mjv-member', actorName: 'Diogo Miranda' });
    expect(res.status).toBe(404);
  });

  // settings-somente-mjv-admin (SET-07..SET-10) — o mjv-member só alcança cliente
  // ao qual está associado. A atribuição é REAL (linhas no banco de teste), para
  // o `existsAssignment` do Prisma rodar de verdade atrás do guard — um dublê do
  // repositório provaria só a fiação, não a consulta.
  describe('mjv-member x atribuição de cliente', () => {
    const sufixo = randomUUID().slice(0, 8);
    const mjvTenantId = randomUUID();
    const clienteAssociadoId = randomUUID();
    const clienteAlheioId = randomUUID();
    const mjvMemberId = randomUUID();
    let prisma: PrismaService;

    beforeAll(async () => {
      prisma = app.get(PrismaService);
      await prisma.tenant.createMany({
        data: [
          { id: mjvTenantId, name: `MJV e2e ${sufixo}`, slug: `mjv-e2e-${sufixo}` },
          { id: clienteAssociadoId, name: `Associado ${sufixo}`, slug: `associado-e2e-${sufixo}` },
          { id: clienteAlheioId, name: `Alheio ${sufixo}`, slug: `alheio-e2e-${sufixo}` },
        ],
      });
      await prisma.user.create({
        data: {
          id: mjvMemberId,
          tenantId: mjvTenantId,
          email: `mjv-member-${sufixo}@e2e.test`,
          name: 'MJV Member e2e',
          appRole: 'mjv-member',
        },
      });
      await prisma.mjvCustomerAssignment.create({
        data: { mjvUserId: mjvMemberId, customerId: clienteAssociadoId },
      });
    });

    afterAll(async () => {
      if (!prisma) return;
      await prisma.mjvCustomerAssignment.deleteMany({ where: { mjvUserId: mjvMemberId } });
      await prisma.user.deleteMany({ where: { id: mjvMemberId } });
      await prisma.tenant.deleteMany({
        where: { id: { in: [mjvTenantId, clienteAssociadoId, clienteAlheioId] } },
      });
    });

    function comoMjvMember(req: request.Test, sub: string | null = mjvMemberId) {
      const r = withGateway(req).set(TENANT, mjvTenantId).set(ROLES, 'mjv-member');
      return sub === null ? r : r.set(SUB, sub);
    }

    // SET-07b
    it('GET /admin/customers/:id/overview de cliente associado -> 200', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAssociadoId}/overview`)
      );
      expect(res.status).toBe(200);
    });

    it('GET /admin/customers/:id/overview de cliente NÃO associado -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAlheioId}/overview`)
      );
      expect(res.status).toBe(403);
    });

    it('GET /admin/customers/:id/overview sem x-user-sub -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAssociadoId}/overview`),
        null
      );
      expect(res.status).toBe(403);
    });

    // mjv-admin não é recortado por atribuição: mesmo cliente alheio, sem sub.
    it('GET /admin/customers/:id/overview com mjv-admin em cliente qualquer -> 200', async () => {
      const res = await withGateway(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAlheioId}/overview`)
      )
        .set(TENANT, mjvTenantId)
        .set(ROLES, 'mjv-admin');
      expect(res.status).toBe(200);
    });

    // SET-08
    it('GET /admin/customers/:id/members de cliente associado -> 200', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAssociadoId}/members`)
      );
      expect(res.status).toBe(200);
    });

    it('GET /admin/customers/:id/members de cliente NÃO associado -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAlheioId}/members`)
      );
      expect(res.status).toBe(403);
    });

    // O guard está na classe: vale também para o handler com @Roles próprio.
    it('PATCH feature-flags em cliente NÃO associado -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).patch(
          `/admin/customers/${clienteAlheioId}/members/${randomUUID()}/feature-flags`
        )
      ).send({ flags: [] });
      expect(res.status).toBe(403);
    });

    // customer-admin segue sem consulta de atribuição: o `:customerId` é inerte
    // para ele e o escopo vem do token.
    it('GET /admin/customers/:id/members com customer-admin (cliente alheio na URL) -> 200', async () => {
      const res = await withGateway(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAlheioId}/members`)
      )
        .set(TENANT, clienteAssociadoId)
        .set(ROLES, 'customer-admin');
      expect(res.status).toBe(200);
    });

    // SET-07 — o drill-in é do mjv-admin; associação não reabre a auditoria.
    it('GET /admin/customers/:id/audit-events com mjv-member, mesmo associado -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get(`/admin/customers/${clienteAssociadoId}/audit-events`)
      );
      expect(res.status).toBe(403);
    });

    // SET-09 — a organização do token do mjv-member é a própria MJV.
    it('GET /admin/organization/overview com mjv-member -> 403', async () => {
      const res = await comoMjvMember(
        request(app.getHttpServer()).get('/admin/organization/overview')
      );
      expect(res.status).toBe(403);
    });
  });
});
