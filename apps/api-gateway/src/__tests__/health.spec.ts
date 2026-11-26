import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';

const readyResponse = (status = 'ok'): Response =>
  ({
    ok: true,
    json: async () => ({ service: 'upstream', status, timestamp: new Date().toISOString() }),
  }) as unknown as Response;

vi.stubGlobal('fetch', vi.fn().mockResolvedValue(readyResponse()));

describe('Health routes', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterEach(() => {
    vi.mocked(fetch).mockReset();
    vi.mocked(fetch).mockResolvedValue(readyResponse());
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  describe('GET /health (liveness)', () => {
    it('retorna 200 e payload de liveness sem depender de upstream', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('ECONNREFUSED'));
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.service).toBe('api-gateway');
      expect(body.status).toBe('ok');
      expect(typeof body.timestamp).toBe('string');
      // Liveness não faz fetch a upstream.
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe('GET /health/ready (readiness)', () => {
    it('retorna 200 e status ok quando os 3 upstreams estão ok', async () => {
      const res = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.service).toBe('api-gateway');
      expect(body.status).toBe('ok');
      expect(body.checks).toEqual({ 'api-auth': 'ok', 'api-app': 'ok', 'api-personas': 'ok' });
    });

    it('retorna 503 e status down quando api-auth está indisponível', async () => {
      vi.mocked(fetch).mockImplementation((input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('3002')) return Promise.reject(new Error('ECONNREFUSED'));
        return Promise.resolve(readyResponse());
      });
      const res = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(res.statusCode).toBe(503);
      const body = res.json();
      expect(body.status).toBe('down');
      expect(body.checks['api-auth']).toBe('down');
      expect(body.checks['api-app']).toBe('ok');
      expect(body.checks['api-personas']).toBe('ok');
    });

    it('retorna 503 quando api-personas está indisponível (todos críticos)', async () => {
      vi.mocked(fetch).mockImplementation((input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('8000')) return Promise.resolve({ ok: false } as unknown as Response);
        return Promise.resolve(readyResponse());
      });
      const res = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(res.statusCode).toBe(503);
      const body = res.json();
      expect(body.status).toBe('down');
      expect(body.checks['api-personas']).toBe('down');
    });
  });
});
