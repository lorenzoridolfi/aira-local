import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { RecaptchaClient } from './recaptcha.client';

vi.mock('../../config/env', () => ({
  env: {
    RECAPTCHA_SECRET_KEY: 'test-secret-key',
    RECAPTCHA_SCORE_THRESHOLD: 0.5,
  },
}));

// ─── helpers ────────────────────────────────────────────────────────────────

function mockFetch(response: object, ok = true) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
    ok,
    status: ok ? 200 : 500,
    json: async () => response,
  } as Response);
}

// ─── testes ─────────────────────────────────────────────────────────────────

describe('RecaptchaClient', () => {
  let client: RecaptchaClient;

  beforeEach(() => {
    client = new RecaptchaClient();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retorna valid=true quando success=true, action correta e score >= threshold', async () => {
    mockFetch({ success: true, score: 0.9, action: 'google_login', challenge_ts: '', hostname: '' });

    const result = await client.verify('valid-token', 'google_login');

    expect(result).toEqual({ valid: true, score: 0.9 });
  });

  it('retorna valid=false quando score < threshold', async () => {
    mockFetch({ success: true, score: 0.3, action: 'google_login', challenge_ts: '', hostname: '' });

    const result = await client.verify('low-score-token', 'google_login');

    expect(result).toEqual({ valid: false, score: 0.3 });
  });

  it('retorna valid=false quando success=false', async () => {
    mockFetch({
      success: false,
      score: 0,
      action: 'google_login',
      'error-codes': ['invalid-input-response'],
    });

    const result = await client.verify('bad-token', 'google_login');

    expect(result.valid).toBe(false);
  });

  it('retorna valid=false quando a action não corresponde', async () => {
    mockFetch({ success: true, score: 0.9, action: 'other_action', challenge_ts: '', hostname: '' });

    const result = await client.verify('valid-token', 'google_login');

    expect(result.valid).toBe(false);
  });

  it('retorna valid=false quando a API retorna status HTTP não-ok', async () => {
    mockFetch({}, false);

    const result = await client.verify('any-token', 'google_login');

    expect(result).toEqual({ valid: false, score: 0 });
  });

  it('retorna valid=false quando fetch lança (falha de rede)', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network error'));

    const result = await client.verify('any-token', 'google_login');

    expect(result).toEqual({ valid: false, score: 0 });
  });

  it('envia secret e token no body da requisição', async () => {
    const spy = mockFetch({
      success: true,
      score: 0.8,
      action: 'google_login',
      challenge_ts: '',
      hostname: '',
    });

    await client.verify('my-token', 'google_login');

    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://www.google.com/recaptcha/api/siteverify');
    expect(init.method).toBe('POST');
    expect(init.body?.toString()).toContain('secret=test-secret-key');
    expect(init.body?.toString()).toContain('response=my-token');
  });
});
