import { Inject, Injectable } from '@nestjs/common';
import { APP_PROVISION_PORT, REFRESH_TOKEN_STORE_PORT } from '../../config/constants';
import { env } from '../../config/env';
import type { AppUser, IAppUserPort } from '../../domain/ports/app-provision.port';
import type { IRefreshTokenStorePort } from '../../domain/ports/refresh-token-store.port';
import { InvalidCredentialsError } from '../../domain/errors';
import { accessTokenTtlFor, JwtTokenService } from '../../infrastructure/token/jwt-token.service';

/** Entrada do login local (credenciais por senha na api-app). */
export interface LoginLocalInput {
  email: string;
  password: string;
  /** Cliente selecionado (mjv-*) — resolve as flags efetivas desse tenant. */
  tenantId?: string;
}

/**
 * Resultado do login local. O controller (T14) é quem materializa o refresh
 * em cookie `aira_rt` (`"<familyId>.<secret>"`); aqui ele trafega estruturado.
 */
export interface LoginLocalResult {
  accessToken: string;
  /** TTL do access token, em segundos (= ACCESS_TOKEN_TTL). */
  expiresIn: number;
  refresh: { familyId: string; secret: string };
  user: AppUser;
}

/**
 * Login local por e-mail/senha: valida credenciais na api-app, emite o access
 * token RS256 e abre uma família de refresh token.
 *
 * Segurança: falha de credencial é **opaca** — `valid:false`, usuário ausente
 * ou inativo retornam o mesmo 401 genérico, sem distinguir o motivo (evita
 * enumeração de usuários). Nunca loga senha nem token.
 */
@Injectable()
export class LoginLocalUseCase {
  constructor(
    @Inject(APP_PROVISION_PORT) private readonly appUser: IAppUserPort,
    @Inject(REFRESH_TOKEN_STORE_PORT) private readonly refreshStore: IRefreshTokenStorePort,
    private readonly jwt: JwtTokenService,
  ) {}

  async execute({ email, password, tenantId }: LoginLocalInput): Promise<LoginLocalResult> {
    const { valid, user } = await this.appUser.verifyCredentials(email, password, tenantId);
    // `user?.status` cobre os dois casos que o `!user` cobria: sem usuário, o
    // optional chain devolve `undefined`, que é `!== 'active'` e cai no mesmo throw.
    if (!valid || user?.status !== 'active') {
      throw new InvalidCredentialsError('Credenciais inválidas');
    }

    const accessToken = this.jwt.signAccessToken({
      sub: user.id,
      azp: 'aira-auth',
      email: user.email,
      name: user.name,
      tenant_id: user.tenantId,
      realm_access: { roles: [user.appRole] },
    });

    const refresh = await this.refreshStore.issue(user.id, user.email);

    return {
      accessToken,
      // Espelha o TTL que a assinatura usou: a conta de demo tem exceção
      // (accessTokenTtlFor), e `expires_in` não pode dizer 900 para um token
      // de 1 dia.
      expiresIn: accessTokenTtlFor(user.email, env.ACCESS_TOKEN_TTL),
      refresh,
      user,
    };
  }
}
