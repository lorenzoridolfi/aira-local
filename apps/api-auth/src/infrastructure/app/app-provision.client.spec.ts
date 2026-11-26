import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoogleProvisioningError } from '../../domain/errors';
import type { AppUser } from '../../domain/ports/app-provision.port';
import { AppUserClient } from './app-provision.client';

const fakeUser: AppUser = {
  id: 'u-1',
  email: 'jane@example.com',
  name: 'Jane Doe',
  appRole: 'customer-member',
  tenantId: 't-1',
  status: 'active',
};

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/** Lê a 1ª chamada de `fetch` como `[url, init]`, falhando se não houve chamada. */
function firstFetchCall(): [string, RequestInit & { headers: Record<string, string> }] {
  const calls = (fetch as ReturnType<typeof vi.fn>).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[0] as [string, RequestInit & { headers: Record<string, string> }];
}

describe('AppUserClient', () => {
  let client: AppUserClient;

  beforeEach(() => {
    // `env` é um Proxy preguiçoso sobre `loadEnv()` (Zod). Estes campos não têm
    // default no schema, então precisam existir para a validação não chamar
    // process.exit(1) ao acessar env.API_APP_URL / env.INTERNAL_UPLOAD_TOKEN.
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client-id');
    vi.stubEnv('SES_SMTP_USER', 'test-smtp-user');
    vi.stubEnv('SES_SMTP_PASS', 'test-smtp-pass');
    client = new AppUserClient();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('verifyCredentials', () => {
    it('retorna valid:true + user quando 2xx', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        jsonResponse({ valid: true, user: fakeUser }),
      );

      const result = await client.verifyCredentials('jane@example.com', 's3cret');

      expect(result).toEqual({ valid: true, user: fakeUser });
      const [url, init] = firstFetchCall();
      expect(url).toContain('/internal/users/verify-credentials');
      expect(init.method).toBe('POST');
      expect(init.headers['x-internal-token']).toBeTruthy();
      const body = JSON.parse(init.body as string);
      expect(body).toEqual({ email: 'jane@example.com', password: 's3cret' });
    });

    it('inclui tenantId no body quando o cliente selecionado é informado', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        jsonResponse({ valid: true, user: fakeUser }),
      );

      await client.verifyCredentials('jane@example.com', 's3cret', 'cust-1');

      const [, init] = firstFetchCall();
      const body = JSON.parse(init.body as string);
      expect(body).toEqual({ email: 'jane@example.com', password: 's3cret', tenantId: 'cust-1' });
    });

    it('retorna valid:false (sem user) quando api-app responde valid:false', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({ valid: false }));

      const result = await client.verifyCredentials('jane@example.com', 'wrong');

      expect(result).toEqual({ valid: false });
    });

    it('repassa as feature flags do user no resultado', async () => {
      const userComFlags: AppUser = { ...fakeUser, featureFlags: { quali: true } };
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        jsonResponse({ valid: true, user: userComFlags }),
      );

      const result = await client.verifyCredentials('jane@example.com', 's3cret');

      expect(result.user?.featureFlags).toEqual({ quali: true });
    });

    it('repassa tenantTools do user no resultado', async () => {
      const tenantTools = { personas_sinteticas: false, workspaces: true, ai_squad: false };
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        jsonResponse({ valid: true, user: { ...fakeUser, tenantTools } }),
      );

      const result = await client.verifyCredentials('jane@example.com', 's3cret');

      expect(result.user?.tenantTools).toEqual(tenantTools);
    });

    it('retorna valid:false quando a resposta não é 2xx', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({}, 500));

      const result = await client.verifyCredentials('jane@example.com', 'x');

      expect(result).toEqual({ valid: false });
    });
  });

  describe('findByEmail', () => {
    it('retorna o AppUser quando 200', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse(fakeUser));

      const result = await client.findByEmail('jane@example.com');

      expect(result).toEqual(fakeUser);
      const [url, init] = firstFetchCall();
      expect(url).toContain('/internal/users/by-email?email=jane%40example.com');
      expect(url).not.toContain('tenantId');
      expect(init.method).toBe('GET');
      expect(init.headers['x-internal-token']).toBeTruthy();
    });

    it('inclui tenantId na query quando o cliente selecionado é informado', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse(fakeUser));

      await client.findByEmail('jane@example.com', 'cust-1');

      const [url] = firstFetchCall();
      expect(url).toContain('email=jane%40example.com');
      expect(url).toContain('tenantId=cust-1');
    });

    it('retorna null quando 404', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({}, 404));

      const result = await client.findByEmail('missing@example.com');

      expect(result).toBeNull();
    });

    it('mapeia falha de REDE (fetch rejeita) para GoogleProvisioningError (502) — não 500 opaco', async () => {
      // Reproduz API_APP_URL inalcançável (ex.: hostname docker no host):
      // `fetch` rejeita com TypeError cujo `cause.code` é ENOTFOUND.
      const netErr = Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ENOTFOUND' },
      });
      (fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(netErr);

      const err = await client.findByEmail('jane@example.com').catch((e) => e);

      expect(err).toBeInstanceOf(GoogleProvisioningError);
      expect(err.httpStatus).toBe(502);
      expect(err.message).toContain('ENOTFOUND');
    });

    it('repassa featureFlags (plano) do WIRE', async () => {
      const userComFlags: AppUser = {
        ...fakeUser,
        featureFlags: { quali: true },
      };
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse(userComFlags));

      const result = await client.findByEmail('jane@example.com');

      expect(result?.featureFlags).toEqual({ quali: true });
      expect(result).not.toHaveProperty('featureFlagsByCustomer');
    });

    it('toAppUser repassa tenantTools', async () => {
      const tenantTools = { personas_sinteticas: true, workspaces: false, ai_squad: true };
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        jsonResponse({ ...fakeUser, tenantTools }),
      );

      const result = await client.findByEmail('jane@example.com');

      expect(result?.tenantTools).toEqual(tenantTools);
    });
  });

  describe('provisionUser', () => {
    it('mapeia sub→keycloakId no body e inclui x-internal-token', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse(fakeUser));

      const result = await client.provisionUser({
        sub: 'google-sub-123',
        email: 'jane@example.com',
        name: 'Jane Doe',
      });

      expect(result).toEqual(fakeUser);
      const [url, init] = firstFetchCall();
      expect(url).toContain('/internal/users/provision');
      expect(init.method).toBe('POST');
      expect(init.headers['x-internal-token']).toBeTruthy();
      const body = JSON.parse(init.body as string);
      expect(body).toEqual({ keycloakId: 'google-sub-123', email: 'jane@example.com', name: 'Jane Doe' });
      expect(body.sub).toBeUndefined();
    });

    it('envia o `picture` do Google como avatarUrl', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse(fakeUser));

      await client.provisionUser({
        sub: 'google-sub-123',
        email: 'jane@example.com',
        name: 'Jane Doe',
        picture: 'https://lh3.googleusercontent.com/a/foto',
      });

      const [, init] = firstFetchCall();
      expect(JSON.parse(init.body as string).avatarUrl).toBe('https://lh3.googleusercontent.com/a/foto');
    });

    it('lança GoogleProvisioningError quando a resposta não é ok', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse('boom', 502));

      await expect(
        client.provisionUser({ sub: 's', email: 'e@example.com', name: 'n' }),
      ).rejects.toBeInstanceOf(GoogleProvisioningError);
    });
  });

  describe('touchLastAccess', () => {
    it('faz POST no touch-access do usuário com o token interno', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({}, 204));

      await client.touchLastAccess('u-1');

      const [url, init] = firstFetchCall();
      expect(url).toMatch(/\/internal\/users\/u-1\/touch-access$/);
      expect(init.method).toBe('POST');
      expect(init.headers['x-internal-token']).toBeDefined();
    });

    it('sem avatarUrl não manda corpo; com avatarUrl manda no corpo', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({}, 204));

      await client.touchLastAccess('u-1');
      await client.touchLastAccess('u-1', 'https://lh3.googleusercontent.com/a/foto');

      const bodies = (fetch as ReturnType<typeof vi.fn>).mock.calls.map(
        ([, init]) => (init as RequestInit).body,
      );
      expect(bodies).toEqual([
        undefined,
        JSON.stringify({ avatarUrl: 'https://lh3.googleusercontent.com/a/foto' }),
      ]);
    });

    it('não rejeita em falha de rede nem em status de erro', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(client.touchLastAccess('u-1')).resolves.toBeUndefined();

      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(jsonResponse({}, 500));
      await expect(client.touchLastAccess('u-1')).resolves.toBeUndefined();
    });
  });
});
