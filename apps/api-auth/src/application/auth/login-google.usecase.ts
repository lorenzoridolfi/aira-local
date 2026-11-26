import { Inject, Injectable } from '@nestjs/common';
import {
  APP_PROVISION_PORT,
  GOOGLE_AUTH_PORT,
  REFRESH_TOKEN_STORE_PORT,
} from '../../config/constants';
import { env } from '../../config/env';
import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { IGoogleAuthPort } from '../../domain/ports/google-auth.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import { accessTokenTtlFor, JwtTokenService } from '../../infrastructure/token/jwt-token.service';

/** Entrada do login Google: o ID token (JWT) emitido pelo Google ao front. */
export interface LoginGoogleInput {
  idToken: string;
  /** Cliente selecionado (mjv-*) — resolve as flags efetivas desse tenant. */
  tenantId?: string;
}

/**
 * Resultado do login: access token RS256 + refresh opaco (`familyId`/`secret`)
 * + identidade resolvida na api-app. O `expiresIn` é o TTL do access (segundos).
 */
export interface LoginGoogleResult {
  accessToken: string;
  expiresIn: number;
  refresh: { familyId: string; secret: string };
  user: AppUser;
}

/**
 * Caso de uso de login via Google (AUTH-03/AUTH-04).
 *
 * Verifica o ID token (assinatura JWKS, `aud`, `iss`, `exp`, `email_verified`),
 * resolve/provisiona o usuário na api-app e emite os tokens da api-auth.
 *
 * Segurança: o ID token e os tokens emitidos NUNCA são logados.
 */
@Injectable()
export class LoginGoogleUseCase {
  constructor(
    @Inject(GOOGLE_AUTH_PORT) private readonly google: IGoogleAuthPort,
    @Inject(APP_PROVISION_PORT) private readonly appUser: IAppUserPort,
    @Inject(REFRESH_TOKEN_STORE_PORT) private readonly refreshStore: IRefreshTokenStorePort,
    private readonly tokens: JwtTokenService,
  ) {}

  async execute({ idToken, tenantId }: LoginGoogleInput): Promise<LoginGoogleResult> {
    // Lança InvalidGoogleTokenError (401) em token inválido / email_verified=false.
    const info = await this.google.verifyIdToken(idToken);

    // Resolve o usuário; provisiona on-the-fly quando ainda não existe na api-app.
    // provisionUser lança GoogleProvisioningError (502) em falha — propagamos.
    const user =
      (await this.appUser.findByEmail(info.email, tenantId)) ??
      (await this.appUser.provisionUser({
        sub: info.sub,
        email: info.email,
        name: info.name,
        picture: info.picture,
      }));

    const accessToken = this.tokens.signAccessToken({
      sub: user.id,
      azp: 'aira-auth',
      email: user.email,
      name: user.name,
      tenant_id: user.tenantId,
      realm_access: { roles: [user.appRole] },
    });

    const refresh = await this.refreshStore.issue(user.id, user.email);
    // Usuário EXISTENTE não passa pelo `provisionUser`, que era o único ponto
    // que gravava o último acesso no login Google. A foto do Google vai junto:
    // ela pode ter mudado desde o último login.
    await this.appUser.touchLastAccess(user.id, info.picture);

    return {
      accessToken,
      // Espelha o TTL que a assinatura usou (exceção da conta de demo).
      expiresIn: accessTokenTtlFor(user.email, env.ACCESS_TOKEN_TTL),
      refresh,
      // `findByEmail` leu a foto ANTERIOR ao touch acima — devolve a atual.
      user: { ...user, avatarUrl: info.picture ?? user.avatarUrl },
    };
  }
}
