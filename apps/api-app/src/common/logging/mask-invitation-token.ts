/**
 * Apaga o token de convite da URL antes de ela entrar no log.
 *
 * ⚠️ **Por que isto existe.** O token de aceite viaja no path
 * (`/invitations/:token`), e o log de requisição do `api-app` usa os serializers
 * padrão do pino — que registram `req.url` inteiro. Sem esta máscara, todo
 * acesso ao link de convite grava em log um segredo que vale por 7 dias e cria
 * um usuário com senha. Quem tivesse leitura de log teria os convites em aberto.
 *
 * Casa **só** os dois paths do fluxo público. `/admin/customers/:id/invitations`
 * e `/admin/organization/invitations` não têm token no path e passam intactos —
 * o que importa, porque mascarar URL demais cega a observabilidade.
 *
 * O prefixo `/app` não aparece aqui: o proxy do gateway usa
 * `rewritePrefix: ''`, então o `api-app` recebe `/invitations/...`.
 *
 * ⚠️ O gateway loga a MESMA URL do seu lado (`disableRequestLogging: false`,
 * também sem redação). Esta função cobre um dos dois lados; o outro está
 * registrado em Todos para a T21.
 */
const PATH_DO_CONVITE = /^(\/invitations\/)([^/?#]+)((?:\/accept)?)(?=$|[/?#])/;

export const TOKEN_MASCARADO = '[REDACTED]';

export function maskInvitationToken(url: string): string {
  return url.replace(PATH_DO_CONVITE, `$1${TOKEN_MASCARADO}$3`);
}
