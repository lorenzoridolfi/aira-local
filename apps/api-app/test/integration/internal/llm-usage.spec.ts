// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { createTestApp } from '../helpers/app-factory';

const TENANT_ID = '77777777-7777-7777-7777-777777777777';
const EVENT_KEY = 'azure:integration-response-1';

describe('POST /internal/llm-usage (Integration)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;

  const payload = {
    event_key: EVENT_KEY,
    provider_response_id: 'integration-response-1',
    tenant_id: TENANT_ID,
    user_id: null,
    correlation_id: 'integration-run-1',
    operation: 'persona_narrative',
    provider: 'azure',
    model: 'gpt-5.4',
    input_tokens: 20,
    output_tokens: 8,
    cached_tokens: 4,
    cache_write_tokens: 6,
    reasoning_tokens: 3,
    total_tokens: 28,
    occurred_at: '2026-08-10T12:00:00.000Z',
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
    });
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });
    await prisma.tenant.create({
      data: { id: TENANT_ID, name: 'LLM Usage Integration', slug: 'llm-usage-integration' },
    });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: TENANT_ID } });
    await prisma.$disconnect();
    await app.close();
  });

  it('cria uma vez e responde 200 para repeticao idempotente', async () => {
    await request(app.getHttpServer())
      .post('/internal/llm-usage')
      .send(payload)
      .expect(201, { created: true });

    await request(app.getHttpServer())
      .post('/internal/llm-usage')
      .send(payload)
      .expect(200, { created: false });

    const events = await prisma.llmUsageEvent.findMany({ where: { eventKey: EVENT_KEY } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      tenantId: TENANT_ID,
      inputTokens: 20,
      outputTokens: 8,
      cachedTokens: 4,
      cacheWriteTokens: 6,
      reasoningTokens: 3,
      totalTokens: 28,
    });
  });

  it('rejeita total inconsistente sem persistir', async () => {
    await request(app.getHttpServer())
      .post('/internal/llm-usage')
      .send({ ...payload, event_key: 'azure:invalid-total', total_tokens: 29 })
      .expect(422);

    expect(
      await prisma.llmUsageEvent.count({ where: { eventKey: 'azure:invalid-total' } }),
    ).toBe(0);
  });

  it('aceita detalhes opcionais ausentes como null', async () => {
    const eventKey = 'azure:integration-without-details';

    await request(app.getHttpServer())
      .post('/internal/llm-usage')
      .send({
        ...payload,
        event_key: eventKey,
        cached_tokens: undefined,
        cache_write_tokens: undefined,
        reasoning_tokens: undefined,
      })
      .expect(201, { created: true });

    expect(await prisma.llmUsageEvent.findUnique({ where: { eventKey } })).toMatchObject({
      cachedTokens: null,
      cacheWriteTokens: null,
      reasoningTokens: null,
    });
  });
});
