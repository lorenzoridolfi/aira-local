import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvisionClient } from '../auth-provision.client';

/** Resposta mínima com a superfície de `Response` que o client consome. */
function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

const PROVISIONED = { keycloakId: 'kc-1', tempPassword: 'Temp!123', resetLink: 'https://reset' };

describe('AuthProvisionClient', () => {
  let client: AuthProvisionClient;

  beforeEach(() => {
    client = new AuthProvisionClient();
    vi.stubGlobal('fetch', vi.fn());
    // O logger do Nest escreve em stdout; silenciar mantém a saída da suíte legível.
    vi.spyOn(client['logger'], 'warn').mockImplementation(() => undefined);
    vi.spyOn(client['logger'], 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('provedor não identificado → tolerado', () => {
    it.each([404, 501, 502, 503, 504])(
      'status %i devolve provisioned:false com warn (não error)',
      async (status) => {
        (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(response(status, 'irrelevante'));

        const outcome = await client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member');

        expect(outcome).toEqual({ provisioned: false, reason: 'provider-unavailable' });
        expect(client['logger'].warn).toHaveBeenCalled();
        expect(client['logger'].error).not.toHaveBeenCalled();
      },
    );

    it('falha de rede (fetch lança) devolve provisioned:false com warn', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const outcome = await client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member');

      expect(outcome).toEqual({ provisioned: false, reason: 'provider-unavailable' });
      expect(client['logger'].warn).toHaveBeenCalled();
      expect(client['logger'].error).not.toHaveBeenCalled();
    });
  });

  describe('provisionamento bem-sucedido', () => {
    it('status 200 devolve provisioned:true com os dados do provedor', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(response(200, PROVISIONED));

      const outcome = await client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member');

      expect(outcome).toEqual({ provisioned: true, ...PROVISIONED });
    });

    it('envia email, name e role no corpo, com o token interno no header', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(response(200, PROVISIONED));

      await client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member');

      const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [
        string,
        RequestInit & { headers: Record<string, string> },
      ];
      expect(url).toContain('/internal/roles/users/provision-admin');
      expect(init.headers['x-internal-token']).toBeTruthy();
      expect(JSON.parse(init.body as string)).toEqual({
        email: 'ana@cliente.com.br',
        name: 'Ana',
        role: 'customer-member',
      });
    });
  });

  describe('erro inesperado → lança sem vazar detalhe interno', () => {
    it.each([400, 401, 403, 409, 500])('status %i lança com mensagem genérica', async (status) => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        response(status, { message: 'Cannot POST /auth/internal/roles/users/provision-admin' }),
      );

      await expect(
        client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member'),
      ).rejects.toThrow('Provisionamento de identidade respondeu de forma inesperada');
      expect(client['logger'].error).toHaveBeenCalled();
    });

    it('a mensagem do erro não carrega rota, corpo do upstream nem nome de serviço', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        response(500, { message: 'Cannot POST /auth/internal/roles/users/provision-admin' }),
      );

      const err = await client
        .provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member')
        .catch((e: Error) => e);

      const message = (err as Error).message;
      for (const proibido of ['provision-admin', 'internal/roles', 'api-auth', 'Keycloak', '500']) {
        expect(message).not.toContain(proibido);
      }
    });

    it('corpo ilegível em resposta 200 lança a mesma mensagem genérica', async () => {
      (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error('Unexpected token < in JSON');
        },
        text: async () => '<html>',
      } as unknown as Response);

      await expect(
        client.provisionAdminUser('ana@cliente.com.br', 'Ana', 'customer-member'),
      ).rejects.toThrow('Provisionamento de identidade respondeu de forma inesperada');
    });
  });
});
