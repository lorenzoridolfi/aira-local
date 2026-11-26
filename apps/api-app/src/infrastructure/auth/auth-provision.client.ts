import { Injectable, Logger } from '@nestjs/common';
import { env } from '../../config/env';
import type { AdminProvisionOutcome, IUserProvisionPort } from '../../application/ports/user-provision.port';

/**
 * Status que significam "não há provedor de identidade atendendo aqui" — e não
 * "o provisionamento falhou". São tolerados: o chamador segue sem provisionar.
 *
 * - `404` — a rota não existe no destino. É o que o api-auth devolve hoje, porque
 *   `API_AUTH_URL` aponta para o prefixo `/auth` do gateway e o `InternalRolesController`
 *   está montado na raiz (ver spec `convite-membros-sem-provedor-identidade`).
 * - `501` — o stub Not Implemented deixado pela remoção do Keycloak.
 * - `502`/`503`/`504` — o serviço não está de pé atrás do proxy.
 */
const PROVIDER_UNAVAILABLE_STATUSES = new Set([404, 501, 502, 503, 504]);

const UNAVAILABLE: AdminProvisionOutcome = { provisioned: false, reason: 'provider-unavailable' };

@Injectable()
export class AuthProvisionClient implements IUserProvisionPort {
  private readonly logger = new Logger(AuthProvisionClient.name);

  async provisionAdminUser(email: string, name: string, role: string): Promise<AdminProvisionOutcome> {
    let res: Response;
    try {
      res = await fetch(`${env.API_AUTH_URL}/internal/roles/users/provision-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-token': env.INTERNAL_UPLOAD_TOKEN,
        },
        body: JSON.stringify({ email, name, role }),
      });
    } catch (err) {
      // Rede/DNS/timeout: o provedor não foi alcançado, logo não foi identificado.
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn({ event: 'provision-admin.provider-unreachable', email, reason });
      return UNAVAILABLE;
    }

    if (PROVIDER_UNAVAILABLE_STATUSES.has(res.status)) {
      this.logger.warn({ event: 'provision-admin.provider-unavailable', email, status: res.status });
      return UNAVAILABLE;
    }

    if (!res.ok) {
      // Erro inesperado (401, 403, 400, 409, 500…): o provedor respondeu, mas errado.
      // O corpo vai para o LOG — nunca para a mensagem do Error, que sobe até a resposta
      // HTTP e vazaria rota interna, status de upstream e nome de serviço ao chamador.
      const body = await res.text().catch(() => '<corpo ilegível>');
      this.logger.error({ event: 'provision-admin.http-error', email, status: res.status, body });
      throw new Error('Provisionamento de identidade respondeu de forma inesperada');
    }

    try {
      const data = (await res.json()) as { keycloakId: string; tempPassword: string; resetLink: string };
      return { provisioned: true, ...data };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.error({ event: 'provision-admin.invalid-payload', email, reason });
      throw new Error('Provisionamento de identidade respondeu de forma inesperada');
    }
  }
}
