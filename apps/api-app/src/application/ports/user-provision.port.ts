/**
 * Dados devolvidos quando o provedor de identidade externo provisionou a conta.
 * É o ramo `provisioned: true` de {@link AdminProvisionOutcome}.
 */
export interface AdminProvisionResult {
  keycloakId: string;
  tempPassword: string;
  resetLink: string;
}

/**
 * Resultado do provisionamento, discriminado por `provisioned`.
 *
 * O ramo `false` existe porque a plataforma **não tem mais provedor de identidade
 * externo**: o Keycloak foi removido (`.specs/features/remover-keycloak`) e as rotas
 * `/internal/roles/*` do api-auth são stub 501, preservadas só como contrato. Quem
 * guarda usuário, senha e papel hoje é a própria api-app.
 *
 * Falha de provisionamento por ausência de provedor não é erro: é o estado esperado.
 * O adapter classifica o sinal do upstream e devolve `provisioned: false` — os use
 * cases seguem sem `keycloakId`, sem senha temporária e sem link de redefinição.
 */
export type AdminProvisionOutcome =
  | ({ provisioned: true } & AdminProvisionResult)
  | { provisioned: false; reason: 'provider-unavailable' };

export interface IUserProvisionPort {
  provisionAdminUser(email: string, name: string, role: string): Promise<AdminProvisionOutcome>;
}

export const USER_PROVISION_PORT = Symbol('UserProvisionPort');
