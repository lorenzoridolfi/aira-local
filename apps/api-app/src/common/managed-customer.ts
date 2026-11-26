import type { AppRole } from './roles';

const MJV_ROLES: readonly AppRole[] = ['mjv-admin', 'mjv-member'];

export interface ManagedCustomerInput {
  /**
   * Roles do usuário, já em lista — o `GatewayContextGuard` popula `req.user.roles`
   * a partir do `x-app-roles` via `parseRolesHeader`.
   */
  roles?: readonly string[];
  /** `x-tenant-id`: derivado do JWT pelo gateway, portanto confiável. */
  tenantId: string;
  /** `:customerId` da rota: enviado pelo cliente, portanto NÃO confiável. */
  customerIdParam?: string;
}

/**
 * Organização sobre a qual a requisição de gestão de acesso age. Função pura:
 * sem Nest, sem I/O.
 *
 * Perfis MJV seguem usando o parâmetro da rota — caminho idêntico ao que já
 * rodava antes desta função existir. Perfis de cliente administram só a
 * própria: o parâmetro é IGNORADO, não comparado.
 *
 * "Qualquer organização" vale só para o `mjv-admin`. O `mjv-member` recebe o
 * parâmetro daqui também, mas fica preso aos clientes a que está associado pelo
 * `MjvMemberAssignmentGuard` (SET-10 de `settings-somente-mjv-admin`), que roda
 * antes do handler. Esta função continua pura e sem I/O: a checagem de
 * atribuição exige banco e mora no guard.
 *
 * Ignorar em vez de comparar é deliberado (D2 em
 * `.specs/features/org-access-management/context.md`). Comparar `:customerId`
 * com o `x-tenant-id` e negar na divergência também funciona, mas mantém o
 * identificador na superfície: a próxima rota do controller nasce vulnerável de
 * novo, e a proteção passa a depender de alguém lembrar de aplicá-la. Derivando
 * do token, o parâmetro sai do alcance do cliente de uma vez.
 *
 * `customerIdParam` vazio ou só espaços é tratado como ausente — um caller MJV
 * nessa situação recai no próprio tenant em vez de escopar em string vazia, que
 * passaria por um filtro válido lá na frente.
 */
export function resolveManagedCustomerId({
  roles,
  tenantId,
  customerIdParam,
}: ManagedCustomerInput): string {
  const param = customerIdParam?.trim();
  const isMjv = roles?.some((role) => MJV_ROLES.includes(role as AppRole)) ?? false;
  if (param && isMjv) {
    return param;
  }
  return tenantId;
}
