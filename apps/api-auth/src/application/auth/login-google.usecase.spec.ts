import { beforeEach, describe, expect, it, vi } from 'vitest';

// O use case lê `env.ACCESS_TOKEN_TTL`; o `env` é um Proxy que chama `loadEnv()`
// (Zod) na primeira leitura e dá `process.exit(1)` se faltarem vars obrigatórias.
// Garantimos os mínimos aqui para o teste rodar sem depender do shell/CI.
process.env.GOOGLE_CLIENT_ID ??= 'test-google-client-id';
process.env.SES_SMTP_USER ??= 'test-smtp-user';
process.env.SES_SMTP_PASS ??= 'test-smtp-pass';

import { env } from '../../config/env';
import { GoogleProvisioningError, InvalidGoogleTokenError } from '../../domain/errors';
import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { GoogleUserInfo, IGoogleAuthPort } from '../../domain/ports/google-auth.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import type { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { LoginGoogleUseCase } from './login-google.usecase';

const googleInfo: GoogleUserInfo = {
  sub: 'google-sub-123',
  email: 'someone@example.com',
  name: 'Some One',
  emailVerified: true,
};

const appUser: AppUser = {
  id: 'user-uuid-1',
  email: 'someone@example.com',
  name: 'Some One',
  appRole: 'mjv-member',
  tenantId: 'tenant-uuid-1',
  status: 'ACTIVE',
};

const refreshResult = { familyId: 'fam-1', secret: 'secret-1' };

describe('LoginGoogleUseCase', () => {
  let google: { verifyIdToken: ReturnType<typeof vi.fn> };
  let appUserPort: {
    findByEmail: ReturnType<typeof vi.fn>;
    provisionUser: ReturnType<typeof vi.fn>;
    touchLastAccess: ReturnType<typeof vi.fn>;
  };
  let refreshStore: { issue: ReturnType<typeof vi.fn> };
  let tokens: { signAccessToken: ReturnType<typeof vi.fn> };
  let usecase: LoginGoogleUseCase;

  beforeEach(() => {
    google = { verifyIdToken: vi.fn().mockResolvedValue(googleInfo) };
    appUserPort = {
      findByEmail: vi.fn().mockResolvedValue(appUser),
      provisionUser: vi.fn().mockResolvedValue(appUser),
      touchLastAccess: vi.fn().mockResolvedValue(undefined),
    };
    refreshStore = { issue: vi.fn().mockResolvedValue(refreshResult) };
    tokens = { signAccessToken: vi.fn().mockReturnValue('signed-access-token') };

    usecase = new LoginGoogleUseCase(
      google as unknown as IGoogleAuthPort,
      appUserPort as unknown as IAppUserPort,
      refreshStore as unknown as IRefreshTokenStorePort,
      tokens as unknown as JwtTokenService,
    );
  });

  it('(a) ID token válido + usuário existente → emite tokens e NÃO provisiona', async () => {
    const result = await usecase.execute({ idToken: 'id-token' });

    expect(appUserPort.findByEmail).toHaveBeenCalledWith(googleInfo.email, undefined);
    expect(appUserPort.provisionUser).not.toHaveBeenCalled();
    // Usuário existente: o último acesso só é gravado por esta chamada.
    // Sem `picture` no ID token: nada de foto para regravar.
    expect(appUserPort.touchLastAccess).toHaveBeenCalledWith(appUser.id, undefined);

    expect(tokens.signAccessToken).toHaveBeenCalledWith({
      sub: appUser.id,
      azp: 'aira-auth',
      email: appUser.email,
      name: appUser.name,
      tenant_id: appUser.tenantId,
      realm_access: { roles: [appUser.appRole] },
    });
    expect(refreshStore.issue).toHaveBeenCalledWith(appUser.id, appUser.email);

    expect(result).toEqual({
      accessToken: 'signed-access-token',
      expiresIn: env.ACCESS_TOKEN_TTL,
      refresh: refreshResult,
      user: appUser,
    });
  });

  it('(b) usuário inexistente → chama provisionUser e então emite', async () => {
    appUserPort.findByEmail.mockResolvedValue(null);

    const result = await usecase.execute({ idToken: 'id-token' });

    expect(appUserPort.provisionUser).toHaveBeenCalledWith({
      sub: googleInfo.sub,
      email: googleInfo.email,
      name: googleInfo.name,
    });
    expect(tokens.signAccessToken).toHaveBeenCalledTimes(1);
    expect(refreshStore.issue).toHaveBeenCalledWith(appUser.id, appUser.email);
    expect(result.accessToken).toBe('signed-access-token');
    expect(result.user).toEqual(appUser);
  });

  it('(b2) ID token com `picture` → regrava a foto e devolve a atual no user', async () => {
    const picture = 'https://lh3.googleusercontent.com/a/nova-foto';
    google.verifyIdToken.mockResolvedValue({ ...googleInfo, picture });
    appUserPort.findByEmail.mockResolvedValue({
      ...appUser,
      avatarUrl: 'https://lh3.googleusercontent.com/a/foto-antiga',
    });

    const result = await usecase.execute({ idToken: 'id-token' });

    expect(appUserPort.touchLastAccess).toHaveBeenCalledWith(appUser.id, picture);
    expect(result.user.avatarUrl).toBe(picture);
  });

  it('(b3) usuário inexistente com `picture` → provisiona já com a foto', async () => {
    const picture = 'https://lh3.googleusercontent.com/a/foto';
    google.verifyIdToken.mockResolvedValue({ ...googleInfo, picture });
    appUserPort.findByEmail.mockResolvedValue(null);

    await usecase.execute({ idToken: 'id-token' });

    expect(appUserPort.provisionUser).toHaveBeenCalledWith({
      sub: googleInfo.sub,
      email: googleInfo.email,
      name: googleInfo.name,
      picture,
    });
  });

  it('(c) verifyIdToken lança → propaga sem emitir tokens', async () => {
    google.verifyIdToken.mockRejectedValue(new InvalidGoogleTokenError('Token Google inválido'));

    await expect(usecase.execute({ idToken: 'bad-token' })).rejects.toBeInstanceOf(
      InvalidGoogleTokenError,
    );

    expect(appUserPort.findByEmail).not.toHaveBeenCalled();
    expect(appUserPort.provisionUser).not.toHaveBeenCalled();
    expect(tokens.signAccessToken).not.toHaveBeenCalled();
    expect(refreshStore.issue).not.toHaveBeenCalled();
  });

  it('(d) provisionUser lança GoogleProvisioningError → propaga sem emitir tokens', async () => {
    appUserPort.findByEmail.mockResolvedValue(null);
    appUserPort.provisionUser.mockRejectedValue(
      new GoogleProvisioningError('Falha ao provisionar'),
    );

    await expect(usecase.execute({ idToken: 'id-token' })).rejects.toBeInstanceOf(
      GoogleProvisioningError,
    );

    expect(tokens.signAccessToken).not.toHaveBeenCalled();
    expect(refreshStore.issue).not.toHaveBeenCalled();
  });
});
