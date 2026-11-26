import { beforeEach, describe, expect, it, vi } from 'vitest';

// O use case lê `env.ACCESS_TOKEN_TTL`; o `env` é um Proxy que chama `loadEnv()`
// na primeira leitura e exige variáveis obrigatórias. Garantimos defaults de
// teste antes do import que carrega `config/env` (mesmo padrão das demais specs).
process.env.GOOGLE_CLIENT_ID ??= 'test-google-client-id';
process.env.SES_SMTP_USER ??= 'test-smtp-user';
process.env.SES_SMTP_PASS ??= 'test-smtp-pass';

import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import { TokenRefreshError } from '../../domain/errors';
import type { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { RefreshTokenUseCase } from './refresh-token.usecase';

const activeUser: AppUser = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice',
  appRole: 'mjv-member',
  tenantId: 'tenant-1',
  status: 'active',
};

function makeDeps() {
  const appUser = {
    verifyCredentials: vi.fn(),
    findByEmail: vi.fn(),
    provisionUser: vi.fn(),
    touchLastAccess: vi.fn().mockResolvedValue(undefined),
  } satisfies IAppUserPort;

  const refreshStore = {
    issue: vi.fn(),
    rotate: vi.fn(),
    revokeFamily: vi.fn().mockResolvedValue(undefined),
  } satisfies IRefreshTokenStorePort;

  const jwt = { signAccessToken: vi.fn().mockReturnValue('access.jwt') } as unknown as JwtTokenService;

  const usecase = new RefreshTokenUseCase(appUser, refreshStore, jwt);
  return { usecase, appUser, refreshStore, jwt };
}

describe('RefreshTokenUseCase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rotaciona com sucesso e usuário ativo → novo access + refresh{familyId, newSecret}', async () => {
    const { usecase, appUser, refreshStore, jwt } = makeDeps();
    refreshStore.rotate.mockResolvedValue({
      secret: 'new-secret',
      userId: activeUser.id,
      email: activeUser.email,
    });
    appUser.findByEmail.mockResolvedValue(activeUser);

    const result = await usecase.execute({ familyId: 'fam-1', secret: 'old-secret' });

    expect(refreshStore.rotate).toHaveBeenCalledWith('fam-1', 'old-secret');
    expect(appUser.findByEmail).toHaveBeenCalledWith(activeUser.email, undefined);
    expect(jwt.signAccessToken).toHaveBeenCalledWith({
      sub: activeUser.id,
      azp: 'aira-auth',
      email: activeUser.email,
      name: activeUser.name,
      tenant_id: activeUser.tenantId,
      realm_access: { roles: [activeUser.appRole] },
    });
    expect(refreshStore.revokeFamily).not.toHaveBeenCalled();
    expect(appUser.touchLastAccess).toHaveBeenCalledWith(activeUser.id);
    expect(result).toEqual({
      accessToken: 'access.jwt',
      expiresIn: expect.any(Number),
      refresh: { familyId: 'fam-1', secret: 'new-secret' },
      user: activeUser,
    });
  });

  it('devolve o user rebuscado com featureFlags (plano) no resultado', async () => {
    const { usecase, appUser, refreshStore } = makeDeps();
    const userComFlags: AppUser = {
      ...activeUser,
      featureFlags: { quali: true, workspaces: false },
    };
    refreshStore.rotate.mockResolvedValue({
      secret: 'new-secret',
      userId: activeUser.id,
      email: activeUser.email,
    });
    appUser.findByEmail.mockResolvedValue(userComFlags);

    const result = await usecase.execute({ familyId: 'fam-1', secret: 'old-secret' });

    expect(result.user).toEqual(userComFlags);
    expect(result.user.featureFlags).toEqual({ quali: true, workspaces: false });
  });

  it('propaga o tenantId (cliente selecionado) ao findByEmail', async () => {
    const { usecase, appUser, refreshStore } = makeDeps();
    refreshStore.rotate.mockResolvedValue({
      secret: 'new-secret',
      userId: activeUser.id,
      email: activeUser.email,
    });
    appUser.findByEmail.mockResolvedValue({ ...activeUser, featureFlags: { workspaces: true } });

    await usecase.execute({ familyId: 'fam-1', secret: 'old-secret', tenantId: 'cust-1' });

    expect(appUser.findByEmail).toHaveBeenCalledWith(activeUser.email, 'cust-1');
  });

  it("reuso ('REUSE') → 401 e NÃO consulta usuário nem assina token", async () => {
    const { usecase, appUser, refreshStore, jwt } = makeDeps();
    refreshStore.rotate.mockResolvedValue('REUSE');

    await expect(usecase.execute({ familyId: 'fam-1', secret: 'stale' })).rejects.toBeInstanceOf(
      TokenRefreshError,
    );

    expect(appUser.findByEmail).not.toHaveBeenCalled();
    expect(jwt.signAccessToken).not.toHaveBeenCalled();
    // O store já revogou a família no reuso; não revogamos de novo.
    expect(refreshStore.revokeFamily).not.toHaveBeenCalled();
  });

  it("família ausente ('NOT_FOUND') → 401 e NÃO consulta usuário nem assina token", async () => {
    const { usecase, appUser, refreshStore, jwt } = makeDeps();
    refreshStore.rotate.mockResolvedValue('NOT_FOUND');

    await expect(usecase.execute({ familyId: 'fam-1', secret: 'whatever' })).rejects.toBeInstanceOf(
      TokenRefreshError,
    );

    expect(appUser.findByEmail).not.toHaveBeenCalled();
    expect(jwt.signAccessToken).not.toHaveBeenCalled();
  });

  it('rotação ok mas usuário inexistente/inativo → revoga a família e 401', async () => {
    const { usecase, appUser, refreshStore, jwt } = makeDeps();
    refreshStore.rotate.mockResolvedValue({
      secret: 'new-secret',
      userId: activeUser.id,
      email: activeUser.email,
    });

    // (i) usuário inexistente
    appUser.findByEmail.mockResolvedValueOnce(null);
    await expect(usecase.execute({ familyId: 'fam-1', secret: 'old' })).rejects.toBeInstanceOf(
      TokenRefreshError,
    );
    expect(refreshStore.revokeFamily).toHaveBeenCalledWith('fam-1');
    expect(appUser.touchLastAccess).not.toHaveBeenCalled();

    // (ii) usuário desativado
    appUser.findByEmail.mockResolvedValueOnce({ ...activeUser, status: 'disabled' });
    await expect(usecase.execute({ familyId: 'fam-2', secret: 'old' })).rejects.toBeInstanceOf(
      TokenRefreshError,
    );
    expect(refreshStore.revokeFamily).toHaveBeenCalledWith('fam-2');

    expect(jwt.signAccessToken).not.toHaveBeenCalled();
  });

  // O refresh PRECISA reaplicar a exceção de TTL da conta de demo
  // (D-LONGSESS-01): todo boot de página chama /auth/refresh, então se só o
  // login a aplicasse, o primeiro F5 rebaixaria a sessão do demo para 15 min.
  it('reaplica o TTL de 1 dia da conta de demo no refresh', async () => {
    const { usecase, appUser, refreshStore } = makeDeps();
    const demo = { ...activeUser, email: 'demo@febraban2026.com.br' };
    refreshStore.rotate.mockResolvedValue({
      secret: 'new-secret',
      userId: demo.id,
      email: demo.email,
    });
    appUser.findByEmail.mockResolvedValue(demo);

    const result = await usecase.execute({ familyId: 'fam-1', secret: 'old-secret' });

    expect(result.expiresIn).toBe(86400);
  });
});
