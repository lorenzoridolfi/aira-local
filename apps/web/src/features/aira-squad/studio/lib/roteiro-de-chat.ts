/**
 * O roteiro de chat do squad (29/10, plano `docs/planning/ai-squads-interacoes-do-chat.md`
 * §4): as mensagens de teste do chat da sessão de referência e o que se espera de cada
 * resposta. A régua do chat, como a verificação final é a do entregável.
 *
 * Funções puras de propósito: o cartão do bloco 5 (`RoteiroDeChatSection`) só as chama,
 * e o que cada uma decide se testa aqui, sem montar o plano.
 */

import type { ChatScriptLine, MomentoDoRoteiro, StudioRecipe, StudioSquad } from "./studio-types";

/** Uma fase como o pedido à Flint a descreve (`FaseDoPedido` do motor). */
export interface FaseDoRoteiro {
  slug: string;
  nome: string;
  tarefa: string;
  /** A fase para para validar: é onde uma linha de gate faz sentido. */
  validacaoHumana: boolean;
}

/** O corpo do `POST /squad/studio/squads/{slug}/propose-chat-script`. */
export interface PedidoDoRoteiro {
  nome: string;
  descricao: string;
  fases: Array<{ slug: string; nome: string; tarefa: string; validacao_humana: boolean }>;
  abas: string[];
}

/** Uma linha como a rota a devolve (`LinhaDoRoteiroDoPainel`). */
export interface LinhaProposta {
  momento: MomentoDoRoteiro;
  fase?: string | null;
  mensagem: string;
  esperado: string;
}

/** Uma sessão concluída do squad, que o ensaio pode usar. */
export interface SessaoDoEnsaio {
  id: string;
  /** O desafio, que é o nome da sessão na lista. */
  desafio: string;
  criada: string;
}

/** O resultado de uma linha no ensaio (`ResultadoDaLinha` do motor). */
export interface ResultadoDoEnsaio {
  momento: MomentoDoRoteiro;
  fase: string | null;
  mensagem: string;
  resposta: string;
  atende: boolean;
  motivo: string;
}

/** As linhas validadas e completas, nas chaves do corpus: o que vai ao PUT e ao ensaio.
    A proposta à espera e a linha sem texto ficam na tela. */
export function linhasValidadas(squad: Pick<StudioSquad, "chatScript">): LinhaProposta[] {
  return (squad.chatScript ?? [])
    .filter((l) => l.validada && l.mensagem.trim() && l.esperado.trim())
    .map((l) => ({
      momento: l.momento,
      ...(l.momento === "gate" && l.fase ? { fase: l.fase } : {}),
      mensagem: l.mensagem.trim(),
      esperado: l.esperado.trim(),
    }));
}

/** "3 de 4 mensagens atendem", a linha de cima do resultado. */
export function placarDoEnsaio(resultados: ResultadoDoEnsaio[]): string {
  const atendem = resultados.filter((r) => r.atende).length;
  const total = resultados.length;
  return `${atendem} de ${total} ${total === 1 ? "mensagem atende" : "mensagens atendem"}`;
}

export function novoId(): string {
  const c = globalThis.crypto;
  return c && typeof c.randomUUID === "function"
    ? c.randomUUID()
    : `linha-${Math.random().toString(36).slice(2, 10)}`;
}

/** As fases do processo na ordem do `ordinal` (nunca a do array, como em
    `plan-summary.fasesEmOrdem`, que não se importa daqui para o resumo não depender
    deste arquivo em círculo), com quem para para validar (o HITL da fase, ou um gate
    declarado): é entre elas que a linha de gate escolhe a sua. */
export function fasesDoRoteiro(recipe: StudioRecipe): FaseDoRoteiro[] {
  const emOrdem = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);
  return emOrdem.map((f) => ({
    slug: f.phaseId,
    nome: f.spec.name,
    tarefa: f.spec.task ?? "",
    validacaoHumana: f.spec.hitl === true || !!f.spec.gate,
  }));
}

export function pedidoDoRoteiro(squad: StudioSquad, recipe: StudioRecipe): PedidoDoRoteiro {
  return {
    nome: squad.name,
    descricao: squad.description,
    fases: fasesDoRoteiro(recipe).map((f) => ({
      slug: f.slug,
      nome: f.nome,
      tarefa: f.tarefa,
      validacao_humana: f.validacaoHumana,
    })),
    abas: (squad.deliverableTabs ?? []).map((aba) => aba.label),
  };
}

/** As linhas que a Flint propôs, prontas para a lista: cada uma com id e à espera. */
export function linhasPropostas(linhas: LinhaProposta[]): ChatScriptLine[] {
  return linhas.map((l) => ({
    id: novoId(),
    momento: l.momento,
    fase: l.momento === "gate" ? (l.fase ?? null) : null,
    mensagem: l.mensagem,
    esperado: l.esperado,
    validada: false,
  }));
}

/** Uma linha em branco, do autor: nasce validada, porque foi ele quem a escreveu. */
export function linhaEmBranco(momento: MomentoDoRoteiro = "entrega"): ChatScriptLine {
  return { id: novoId(), momento, fase: null, mensagem: "", esperado: "", validada: true };
}

export function linhasPendentes(squad: Pick<StudioSquad, "chatScript">): number {
  return (squad.chatScript ?? []).filter((l) => !l.validada).length;
}

/** A frase do resumo do bloco 5 enquanto há proposta à espera; `""` sem nada a validar. */
export function fraseDeValidacao(squad: Pick<StudioSquad, "chatScript">): string {
  const n = linhasPendentes(squad);
  if (n === 0) return "";
  return `${n} ${n === 1 ? "mensagem" : "mensagens"} a validar`;
}

/** O que a Flint ainda não propôs e já poderia: fases definidas e roteiro vazio. */
export function precisaDeProposta(squad: Pick<StudioSquad, "chatScript">, recipe: StudioRecipe): boolean {
  return recipe.phases.length > 0 && (squad.chatScript ?? []).length === 0;
}
