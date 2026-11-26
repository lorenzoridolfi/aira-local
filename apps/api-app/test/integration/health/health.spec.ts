// eslint-disable-next-line @typescript-eslint/no-require-imports
const request = require('supertest');
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { json, urlencoded } from 'express';
import { AppModule } from '../../../src/app.module';
import { DomainExceptionFilter } from '../../../src/presentation/filters/domain-exception.filter';
import { PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { createTestApp } from '../helpers/app-factory';

describe('Health (Integration)', () => {
  describe('GET /health (liveness)', () => {
    let app: INestApplication;

    beforeAll(async () => {
      app = await createTestApp();
    });

    afterAll(async () => {
      await app.close();
    });

    it('retorna 200 com payload de liveness válido', async () => {
      const res = await request(app.getHttpServer()).get('/health');
      expect(res.status).toBe(200);
      expect(res.body.service).toBe('api-app');
      expect(res.body.status).toBe('ok');
      expect(typeof res.body.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
    });
  });

  describe('GET /health/ready com Prisma saudável', () => {
    let app: INestApplication;

    beforeAll(async () => {
      app = await createTestApp();
    });

    afterAll(async () => {
      await app.close();
    });

    it('retorna 200 com checks.db=ok', async () => {
      const res = await request(app.getHttpServer()).get('/health/ready');
      expect(res.status).toBe(200);
      expect(res.body.service).toBe('api-app');
      expect(res.body.status).toBe('ok');
      expect(res.body.checks).toEqual({ db: 'ok' });
      expect(typeof res.body.timestamp).toBe('string');
    });
  });

  describe('GET /health/ready com Prisma indisponível', () => {
    let app: INestApplication;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(PrismaService)
        .useValue({
          $queryRaw: vi.fn().mockRejectedValue(new Error('db down')),
          // PrismaModule é @Global; lifecycle hooks não são necessários no mock
          onModuleInit: vi.fn(),
          onModuleDestroy: vi.fn(),
        })
        .compile();

      app = moduleRef.createNestApplication();
      app.useLogger(false);
      app.useGlobalFilters(new DomainExceptionFilter());
      app.use(json({ limit: '1mb' }));
      app.use(urlencoded({ extended: true, limit: '1mb' }));
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it('retorna 503 com checks.db=down', async () => {
      const res = await request(app.getHttpServer()).get('/health/ready');
      expect(res.status).toBe(503);
      expect(res.body.service).toBe('api-app');
      expect(res.body.status).toBe('down');
      expect(res.body.checks).toEqual({ db: 'down' });
    });
  });
});
