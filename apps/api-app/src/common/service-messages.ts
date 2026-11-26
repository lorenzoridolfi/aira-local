/**
 * Mensagem devolvida ao cliente quando uma operação falha por erro **inesperado**.
 *
 * Erros de negócio (duplicado, sem permissão, fora do plano) continuam com a mensagem
 * específica que ajuda o usuário a agir. Esta aqui cobre o resto — e é deliberadamente
 * genérica: a alternativa era ecoar o erro cru, que vazava rota interna, status de
 * upstream e nome de serviço para quem chamou a API.
 *
 * A segunda frase só é verdadeira porque todo caminho que a usa emite log estruturado em
 * nível `error` e grava auditoria interna. Ao reaproveitar esta constante, mantenha as
 * duas coisas — senão a mensagem vira promessa vazia.
 */
export const SERVICE_UNSTABLE_MESSAGE =
  'Serviço temporariamente instável. O time responsável já foi informado.';
