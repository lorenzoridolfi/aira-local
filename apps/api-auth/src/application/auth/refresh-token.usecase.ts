import { Inject, Injectable } from '@nestjs/common';
import { APP_PROVISION_PORT, REFRESH_TOKEN_STORE_PORT } from '../../config/constants';
import { env } from '../../config/env';
import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import { TokenRefreshError } from '../../domain/errors';
import { accessTokenTtlFor, JwtTokenService } from '../../infrastructure/token/jwt-token.service';

/** Entrada do refresh: identidade da família + secret apresentado pelo cliente. */
export interface RefreshTokenInput {
  familyId: string;
  secret: string;
  /**
   * Cliente selecionado (mjv-*) — resolve as flags efetivas desse tenant. O front
   * força um refresh ao trocar de cliente passando este valor; ausente ⇒ sem
   * contexto (mjv-* recebe `featureFlags` vazio).
   */
  tenantId?: string;
}

/**
 * Resultado do refresh. O controller (T14) materializa `refresh` no cookie
 * `aira_rt` (`"<familyId>.<secret>"`) — aqui ele trafega estruturado, mantendo
 * a mesma família com o novo secret rotacionado.
 */
export interface RefreshTokenResult {
  accessToken: string;
  /** TTL do access token, em segundos (= ACCESS_TOKEN_TTL). */
  expiresIn: number;
  refresh: { familyId: string; secret: string };
  /**
   * Usuário rebuscado na api-app (inclui feature flags). O controller usa-o
   * para espelhar no corpo do refresh as mesmas flags do login. O JWT
   * permanece inalterado — as flags NÃO viram claim.
   */
  user: AppUser;
}

/**
 * Rotação do refresh token (opaco, por família) com detecção de reuso e
 * re-emissão do access token RS256.
 *
 * Segurança: toda falha de refresh é **opaca** — `'NOT_FOUND'`, `'REUSE'` e
 * usuário ausente/inativo retornam o mesmo 401 genérico, sem distinguir o
 * motivo. No reuso o store já revogou a família; quando o usuário some ou é
 * desativado, a família é revogada aqui antes do 401. Nunca loga secret/token.
 */
@Injectable()
export class RefreshTokenUseCase {
  constructor(
    @Inject(APP_PROVISION_PORT) private readonly appUser: IAppUserPort,
    @Inject(REFRESH_TOKEN_STORE_PORT) private readonly refreshStore: IRefreshTokenStorePort,
    private readonly jwt: JwtTokenService,
  ) {}

  async execute({ familyId, secret, tenantId }: RefreshTokenInput): Promise<RefreshTokenResult> {
    const result = await this.refreshStore.rotate(familyId, secret);

    // 'REUSE' → store já revogou a família; 'NOT_FOUND' → ausente/expirada.
    if (result === 'REUSE' || result === 'NOT_FOUND') {
      throw new TokenRefreshError('Refresh token inválido');
    }

    const user = await this.appUser.findByEmail(result.email, tenantId);
    // Usuário ausente cai no mesmo ramo: `undefined?.status` é `undefined`,
    // que não é `'active'` — a família é revogada e o refresh falha.
    if (user?.status !== 'active') {
      await this.refreshStore.revokeFamily(familyId);
      throw new TokenRefreshError('Refresh token inválido');
    }

    // Todo boot de página e toda renovação do access token passam aqui: é o
    // sinal de uso real. Sem isto, "último acesso" = data do último login.
    await this.appUser.touchLastAccess(user.id);

    const accessToken = this.jwt.signAccessToken({
      sub: user.id,
      azp: 'aira-auth',
      email: user.email,
      name: user.name,
      tenant_id: user.tenantId,
      realm_access: { roles: [user.appRole] },
    });

    return {
      accessToken,
      // Espelha o TTL que a assinatura usou (exceção da conta de demo). O
      // refresh PRECISA reaplicá-la: todo boot de página chama /auth/refresh, e
      // sem isso o primeiro F5 rebaixaria a sessão do demo para 15 min.
      expiresIn: accessTokenTtlFor(user.email, env.ACCESS_TOKEN_TTL),
      refresh: { familyId, secret: result.secret },
      user,
    };
  }
}
