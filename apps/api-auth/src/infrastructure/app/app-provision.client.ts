import { Injectable } from '@nestjs/common';
import { env } from '../../config/env';
import { GoogleProvisioningError } from '../../domain/errors';
import type { AppUser, IAppUserPort, ProvisionUserInput } from '../../domain/ports/app-provision.port';

/**
 * Mapeia o WIRE JSON da api-app para o {@link AppUser} do domínio. Repassa as
 * feature flags efetivas (`featureFlags`, mapa único e plano) quando presentes;
 * ausentes ficam `undefined` (ex.: resposta do `provision` no primeiro login,
 * ou mjv-* sem cliente selecionado).
 */
function toAppUser(raw: AppUser): AppUser {
  return {
    id: raw.id,
    email: raw.email,
    name: raw.name,
    appRole: raw.appRole,
    tenantId: raw.tenantId,
    status: raw.status,
    avatarUrl: raw.avatarUrl,
    featureFlags: raw.featureFlags,
    // Whitelist: campo que não estiver aqui não chega ao corpo do login/refresh.
    tenantTools: raw.tenantTools,
  };
}

/**
 * Ponte REST para a api-app (endpoints internos protegidos por `x-internal-token`):
 * verificação de credenciais, busca por email e provisionamento de usuário.
 */
@Injectable()
export class AppUserClient implements IAppUserPort {
  private get headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-internal-token': env.INTERNAL_UPLOAD_TOKEN,
    };
  }

  /**
   * `fetch` com falha de REDE (DNS/conexão/timeout — ex.: API_APP_URL apontando
   * para um host inalcançável) traduzida em {@link GoogleProvisioningError}
   * (502). Sem isso, o `TypeError: fetch failed` cru escaparia do
   * `DomainExceptionFilter` (que só captura `DomainError`) e viraria um 500
   * opaco, sem log da causa — indistinguível de um bug interno. O corpo do
   * request (id_token/senha) nunca entra na mensagem.
   */
  private async fetchApp(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, init);
    } catch (err) {
      const code = (err as { cause?: { code?: string } }).cause?.code ?? 'ERR_NETWORK';
      throw new GoogleProvisioningError(`api-app inalcançável (${code})`);
    }
  }

  async verifyCredentials(
    email: string,
    password: string,
    tenantId?: string,
  ): Promise<{ valid: boolean; user?: AppUser }> {
    const res = await fetch(`${env.API_APP_URL}/internal/users/verify-credentials`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ email, password, tenantId }),
    });

    if (!res.ok) {
      return { valid: false };
    }

    const body = (await res.json()) as { valid: boolean; user?: AppUser };
    if (!body.valid || !body.user) {
      return { valid: false };
    }
    return { valid: true, user: toAppUser(body.user) };
  }

  async findByEmail(email: string, tenantId?: string): Promise<AppUser | null> {
    const tenantQuery = tenantId ? `&tenantId=${encodeURIComponent(tenantId)}` : '';
    const res = await this.fetchApp(
      `${env.API_APP_URL}/internal/users/by-email?email=${encodeURIComponent(email)}${tenantQuery}`,
      {
        method: 'GET',
        headers: this.headers,
      },
    );

    if (res.status === 404) {
      return null;
    }

    if (!res.ok) {
      const body = await res.text();
      throw new GoogleProvisioningError(`Falha ao buscar usuário no api-app (${res.status}): ${body}`);
    }

    return toAppUser((await res.json()) as AppUser);
  }

  async provisionUser(input: ProvisionUserInput): Promise<AppUser> {
    // WIRE da api-app preservado: a coluna histórica `keycloakId` recebe o `sub`.
    const res = await this.fetchApp(`${env.API_APP_URL}/internal/users/provision`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        keycloakId: input.sub,
        email: input.email,
        name: input.name,
        avatarUrl: input.picture,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new GoogleProvisioningError(`Falha ao provisionar usuário no api-app (${res.status}): ${body}`);
    }

    // O endpoint `provision` pode não retornar as flags: ficam undefined (1º login → default no front).
    return toAppUser((await res.json()) as AppUser);
  }

  async touchLastAccess(userId: string, avatarUrl?: string): Promise<void> {
    // Falha de rede ou status ≠ 2xx são engolidos de propósito: a única perda é
    // a precisão da coluna "último acesso" — mesma regra do `verify-credentials`.
    try {
      await fetch(`${env.API_APP_URL}/internal/users/${encodeURIComponent(userId)}/touch-access`, {
        method: 'POST',
        headers: this.headers,
        ...(avatarUrl ? { body: JSON.stringify({ avatarUrl }) } : {}),
      });
    } catch {
      // best-effort
    }
  }
}

/** @deprecated Renomeado para {@link AppUserClient}; alias de retrocompat. */
export const AppProvisionClient = AppUserClient;
