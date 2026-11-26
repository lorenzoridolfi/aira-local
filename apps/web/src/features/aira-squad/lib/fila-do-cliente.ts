/**
 * A fila do cliente lida da lista de sessões (`GET /squad/v1/session`).
 *
 * O motor mantém uma sessão em andamento por cliente: as outras esperam a vez. A pausada
 * guarda a vez por um tempo e, com alguém esperando, a perde e segue pausada. A home, a
 * sala e a biblioteca contam essa mesma história, e é daqui que as três a leem: quem tem a
 * vez, quem espera, e se a sessão aberta ainda a guarda.
 *
 * Função pura de propósito: nada aqui busca nem guarda estado. Os textos que saem desta
 * leitura moram ao lado, em `textos-da-fila.ts`.
 *
 * `created_by_name`, `holds_slot` e `paused_at` são opcionais no contrato. Sem eles a
 * leitura continua valendo, só com menos detalhe: sem nome, sem prazo e sem horário.
 */

import type { SquadSessionSummary } from "./squad-engine";

/** O que a leitura da fila usa de cada sessão da lista. */
export type SessaoDaFila = Pick<
  SquadSessionSummary,
  "id" | "status" | "queue_position" | "created_by_name" | "holds_slot" | "paused_at"
>;

export interface LeituraDaFila {
  /** A sessão do cliente que tem a vez: rodando, no gate ou pausada que ainda a guarda. */
  emAndamento: SessaoDaFila | null;
  /** As sessões que esperam a vez, da frente para o fim. */
  naFila: SessaoDaFila[];
  /** As pausadas e as paradas no gate que não guardam mais a vez (ids). */
  semAVez: string[];
  /** A sessão aberta na sala, quando a lista a traz. */
  atual: SessaoDaFila | null;
  /** A sessão em andamento à frente da atual. `null` quando a atual é quem tem a vez, ou
      quando ninguém a tem. */
  aFrente: SessaoDaFila | null;
  /** As que esperam na fila, fora a atual. */
  esperando: SessaoDaFila[];
  /** A atual está pausada e a vez passou para outra sessão do cliente. */
  vezPassou: boolean;
}

export const FILA_VAZIA: LeituraDaFila = {
  emAndamento: null,
  naFila: [],
  semAVez: [],
  atual: null,
  aFrente: null,
  esperando: [],
  vezPassou: false,
};

/** O primeiro nome de quem criou a sessão, ou `null` sem o campo. */
export function primeiroNome(nome: string | null | undefined): string | null {
  const primeiro = nome?.trim().split(/\s+/)[0];
  return primeiro || null;
}

const mesmoNome = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");

/** A sessão é de quem está logado. Sem o `created_by_name` (ou sem o nome de quem está
    logado) não dá para saber, e a tela usa a versão do time. */
export function ehPropria(s: Pick<SessaoDaFila, "created_by_name">, meuNome: string | null | undefined): boolean {
  if (!s.created_by_name?.trim() || !meuNome?.trim()) return false;
  return mesmoNome(s.created_by_name, meuNome);
}

/** Tem a vez sem depender do resto da lista: o que o motor afirma. */
function temAVezDeclarada(s: SessaoDaFila): boolean {
  if (s.status === "running") return true;
  if (s.status === "awaiting") return s.holds_slot !== false;
  return s.status === "paused" && s.holds_slot === true;
}

/** A sessão conta como em andamento. A pausada sem `holds_slot` guarda a vez enquanto
    nenhuma outra sessão do cliente a tem: se outra já roda, a vez passou. */
function temAVez(s: SessaoDaFila, lista: SessaoDaFila[]): boolean {
  if (s.status !== "paused" || s.holds_slot !== undefined) return temAVezDeclarada(s);
  return !lista.some((outra) => outra.id !== s.id && temAVezDeclarada(outra));
}

/** Sem a posição do motor, a sessão vai para o fim da fila lida. */
const SEM_POSICAO = Number.MAX_SAFE_INTEGER;

const ORDEM_DA_VEZ: Partial<Record<SessaoDaFila["status"], number>> = { running: 0, awaiting: 1, paused: 2 };

/**
 * Lê a fila do cliente. `sessaoAtualId` é a sessão aberta na sala (ausente na home e na
 * biblioteca): com ela, a leitura diz quem está à frente dela, quem espera além dela e se
 * a vez dela passou.
 */
export function lerFila(
  lista: readonly SessaoDaFila[] | null | undefined,
  sessaoAtualId?: string | null,
): LeituraDaFila {
  const sessoes = lista ? [...lista] : [];
  if (sessoes.length === 0) return FILA_VAZIA;

  const comAVez = sessoes
    .filter((s) => temAVez(s, sessoes))
    .sort((a, b) => (ORDEM_DA_VEZ[a.status] ?? 9) - (ORDEM_DA_VEZ[b.status] ?? 9));
  const emAndamento = comAVez[0] ?? null;
  const naFila = sessoes
    .filter((s) => s.status === "queued")
    // Sem posição (motor anterior), a ordem da lista fica: o `sort` é estável.
    .sort((a, b) => (a.queue_position || SEM_POSICAO) - (b.queue_position || SEM_POSICAO));
  const semAVez = sessoes
    .filter((s) => (s.status === "paused" || s.status === "awaiting") && !temAVez(s, sessoes))
    .map((s) => s.id);

  const atual = sessaoAtualId ? (sessoes.find((s) => s.id === sessaoAtualId) ?? null) : null;
  const aFrente = emAndamento && emAndamento.id !== sessaoAtualId ? emAndamento : null;

  return {
    emAndamento,
    naFila,
    semAVez,
    atual,
    aFrente,
    esperando: naFila.filter((s) => s.id !== sessaoAtualId),
    vezPassou: !!atual && atual.status === "paused" && semAVez.includes(atual.id),
  };
}
