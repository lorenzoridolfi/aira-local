import { beforeEach, describe, expect, it, vi } from 'vitest';

// O `env` real (config/env.ts) valida vars obrigatórias via Zod e chama
// process.exit fora do runtime da app. Mockamos apenas o que o use case lê
// (ACCESS_TOKEN_TTL). vi.mock é içado acima dos imports.
vi.mock('../../config/env', () => ({
  env: { ACCESS_TOKEN_TTL: 900 },
}));

import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import { InvalidCredentialsError } from '../../domain/errors';
import type { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { LoginLocalUseCase } from './login-local.usecase';

const ACTIVE_USER: AppUser = {
  id: 'user-uuid-1',
  email: 'alice@customer.com',
  name: 'Alice',
  appRole: 'customer-member',
  tenantId: 'tenant-1',
  status: 'active',
};

function makeMocks() {
  const appUser = {
    verifyCredentials: vi.fn(),
    findByEmail: vi.fn(),
    provisionUser: vi.fn(),
    touchLastAccess: vi.fn().mockResolvedValue(undefined),
  } satisfies IAppUserPort;

  const refreshStore = {
    issue: vi.fn(),
    rotate: vi.fn(),
    revokeFamily: vi.fn(),
  } satisfies IRefreshTokenStorePort;

  const jwt = {
    signAccessToken: vi.fn(),
    verifyAccessToken: vi.fn(),
  } as unknown as JwtTokenService;

  const usecase = new LoginLocalUseCase(appUser, refreshStore, jwt);
  return { appUser, refreshStore, jwt, usecase };
}

describe('LoginLocalUseCase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('credenciais válidas → assina o access, emite refresh e retorna o shape esperado', async () => {
    const { appUser, refreshStore, jwt, usecase } = makeMocks();
    appUser.verifyCredentials.mockResolvedValue({ valid: true, user: ACTIVE_USER });
    (jwt.signAccessToken as ReturnType<typeof vi.fn>).mockReturnValue('signed.access.token');
    refreshStore.issue.mockResolvedValue({ familyId: 'fam-1', secret: 'sek-1' });

    const result = await usecase.execute({ email: ACTIVE_USER.email, password: 's3nha' });

    expect(appUser.verifyCredentials).toHaveBeenCalledWith(ACTIVE_USER.email, 's3nha', undefined);
    expect(jwt.signAccessToken).toHaveBeenCalledWith({
      sub: ACTIVE_USER.id,
      azp: 'aira-auth',
      email: ACTIVE_USER.email,
      name: ACTIVE_USER.name,
      tenant_id: ACTIVE_USER.tenantId,
      realm_access: { roles: [ACTIVE_USER.appRole] },
    });
    expect(refreshStore.issue).toHaveBeenCalledWith(ACTIVE_USER.id, ACTIVE_USER.email);
    expect(result).toEqual({
      accessToken: 'signed.access.token',
      expiresIn: 900,
      refresh: { familyId: 'fam-1', secret: 'sek-1' },
      user: ACTIVE_USER,
    });
  });

  it('valid:false → lança 401 genérico e NÃO emite token nem refresh', async () => {
    const { appUser, refreshStore, jwt, usecase } = makeMocks();
    appUser.verifyCredentials.mockResolvedValue({ valid: false });

    await expect(usecase.execute({ email: 'x@y.com', password: 'errada' })).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    expect(jwt.signAccessToken).not.toHaveBeenCalled();
    expect(refreshStore.issue).not.toHaveBeenCalled();
  });

  // ⚠️ Este caso existe por causa da troca de `!valid || !user || user.status !== 'active'`
  // por `!valid || user?.status !== 'active'` (typescript:S6582). É o ramo que a
  // transformação poderia perder em silêncio: credencial válida SEM usuário no corpo da
  // resposta. Sem ele, a suíte ficaria verde mesmo com o optional chain aplicado errado.
  it('valid:true sem usuário no retorno → lança 401 genérico e NÃO emite token nem refresh', async () => {
    const { appUser, refreshStore, jwt, usecase } = makeMocks();
    appUser.verifyCredentials.mockResolvedValue({ valid: true });

    await expect(
      usecase.execute({ email: ACTIVE_USER.email, password: 's3nha' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(jwt.signAccessToken).not.toHaveBeenCalled();
    expect(refreshStore.issue).not.toHaveBeenCalled();
  });

  it('usuário não-ativo → lança 401 genérico e NÃO emite token nem refresh', async () => {
    const { appUser, refreshStore, jwt, usecase } = makeMocks();
    appUser.verifyCredentials.mockResolvedValue({
      valid: true,
      user: { ...ACTIVE_USER, status: 'suspended' },
    });

    await expect(
      usecase.execute({ email: ACTIVE_USER.email, password: 's3nha' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(jwt.signAccessToken).not.toHaveBeenCalled();
    expect(refreshStore.issue).not.toHaveBeenCalled();
  });
});
