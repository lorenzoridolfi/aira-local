import { lerLimiteCapacidade } from "@/features/synthetic-users/lib/limite-capacidade";
import { pesquisasApi } from "./pesquisas-api";

/**
 * Id da pesquisa de cada grupo, estável entre regerações do roteiro.
 *
 * O roteiro é regerado várias vezes até o usuário aprovar, e cada regeração é
 * uma chamada de LLM paga. Sem um id compartilhado, cada uma vira uma linha
 * órfã no ledger de consumo. O mesmo id é enviado ao iniciar a pesquisa e é
 * adotado lá como `entrevista_id` — é isso que faz o custo do roteiro e o da
 * pesquisa caírem num `correlation_id` só.
 *
 * **Um id por grupo, não por sessão de setup.** `/questionarios/gerar` já é
 * chamado uma vez por grupo, e cada pesquisa é de um grupo só: o custo do
 * roteiro do grupo B tem de ficar na pesquisa de B. O singleton anterior
 * atribuía os três roteiros à primeira pesquisa iniciada — e, pior, o reset
 * global no fim daquela pesquisa deixava as seguintes sem roteiro nenhum
 * embaixo. Ver D-02 em `.specs/features/quali-correlation-id-unico/context.md`.
 *
 * Estado de módulo (e não de contexto React) de propósito: o valor precisa
 * sobreviver a remontagens de componente entre os steps do setup, e não é
 * estado de renderização — nada na UI depende dele.
 */
type Sessao = {
  /** A PROMESSA, não o id: memorizá-la é o que dedupe chamadas concorrentes. */
  id: Promise<string | undefined>;
  /** Guardado para o `DELETE` do descarte, que não tem de onde tirar o token. */
  token: string | null;
  /** Idem: o setup é registrado no tenant do cliente, e o descarte precisa dele. */
  customerHeaders?: Record<string, string>;
};

const sessoes = new Map<string, Sessao>();

/**
 * Lote do clique em "Criar questionário"/"Usar questionário salvo": os
 * rascunhos dos grupos abertos depois dele o levam, e o teto "Pesquisas quali"
 * da Capacidade conta 1 por lote — não 1 por grupo.
 */
let lote: string | undefined;

/**
 * Reserva a vaga do clique ANTES de gerar ou de reaproveitar o questionário.
 *
 * Relança só o 422 de limite de capacidade — é ele que tem de barrar o clique.
 * Qualquer outra falha segue em frente sem lote (os rascunhos contam 1 cada),
 * pelo mesmo motivo do `getPesquisaId`: a reserva não pode impedir o usuário
 * de gerar o roteiro.
 */
export async function reservarLote(
  token: string | null,
  customerHeaders?: Record<string, string>,
): Promise<void> {
  try {
    lote = (await pesquisasApi.reservarLote(token, lote, customerHeaders)).lote_id;
  } catch (err) {
    if (lerLimiteCapacidade(err)) throw err;
  }
}

/**
 * Id da pesquisa deste grupo, abrindo a sessão na primeira chamada.
 *
 * Memoizada por grupo: uma requisição por grupo por sessão de setup, não uma
 * por regeração.
 *
 * Devolve `undefined` quando o servidor não responde — e nesse caso NÃO
 * memoriza, para que a próxima regeração tente de novo. Falhar aqui degrada a
 * agregação do custo (o roteiro vai sem `pesquisa_id` e ganha um id de
 * fallback no backend), mas não pode impedir o usuário de gerar o roteiro.
 *
 * `customerHeaders` tem de ser o MESMO do `/v2/gerar`: o backend registra o id
 * no tenant resolvido aqui e só o adota se o tenant do `/v2/gerar` bater.
 */
export function getPesquisaId(
  grupoId: string,
  token: string | null,
  customerHeaders?: Record<string, string>,
): Promise<string | undefined> {
  const existente = sessoes.get(grupoId);
  if (existente) return existente.id;

  const id = pesquisasApi
    .abrirSetup(token, grupoId, customerHeaders, lote)
    .then((r) => r.pesquisa_id)
    .catch(() => {
      sessoes.delete(grupoId);
      return undefined;
    });

  sessoes.set(grupoId, { id, token, customerHeaders });
  return id;
}

/**
 * Esquece o id de UM grupo — chamado ao iniciar a pesquisa daquele grupo.
 *
 * Sem `DELETE`: aquele id acabou de ser adotado, e quem encerra a chave é o
 * backend, no fim da síntese. Disparar o descarte aqui tiraria uma pesquisa em
 * curso do controle dele.
 *
 * Os ids dos outros grupos sobrevivem — é isso que mantém o roteiro do grupo B
 * ligado à pesquisa de B.
 */
export function resetPesquisaId(grupoId: string): void {
  sessoes.delete(grupoId);
}

/**
 * Esquece todos os ids — chamado ao descartar a review (começar do zero).
 *
 * Estes são os setups abandonados: roteiro gerado, pesquisa nunca iniciada.
 * Dispara o `DELETE` de cada um antes de limpar, best-effort — falha é
 * ignorada, e a chave que sobrar expira sozinha.
 */
export function resetTodos(): void {
  for (const { id, token, customerHeaders } of sessoes.values()) {
    void id
      .then((v) => (v ? pesquisasApi.descartarSetup(token, v, customerHeaders) : undefined))
      .catch(() => {});
  }
  sessoes.clear();
  lote = undefined;
}
