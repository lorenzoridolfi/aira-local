/**
 * O estado do composer da sala, por estado da sessão.
 *
 * A regra é uma só: cada momento da sessão define o que o campo faz, e o campo diz
 * isso no placeholder antes de a pessoa digitar. Sem destino para o texto, o campo
 * fecha e explica; nunca aceita e descarta, nunca finge que registrou. A tabela
 * inteira está em `.specs/features/web-chat-da-sessao/spec.md` §2; desde o
 * `chat-da-sessao-v4` o motor classifica cada mensagem e devolve o destino, então o
 * campo só fecha quando não há sessão viva para receber o texto.
 *
 * Função pura de propósito: o `CanvasView` só junta os pedaços de estado que já tem
 * e a chama; o que cada estado diz se testa aqui, sem montar a sala.
 */

import type { HubStage, SessionOutcome } from "../types";

export interface ComposerInput {
  stage: HubStage;
  /** O gate pendente, se houver: com a pergunta do orquestrador ou só o aprovar. */
  gate: "none" | "question" | "plain";
  /** A resposta do gate está em voo (`/resume` ainda não respondeu). */
  resuming: boolean;
  /** Uma pergunta ao chat está em voo (`/chat` ainda não respondeu). */
  answering: boolean;
  outcome: SessionOutcome;
}

export interface ComposerState {
  disabled: boolean;
  placeholder: string;
}

export function composerStateFor(input: ComposerInput): ComposerState {
  if (input.answering) return { disabled: true, placeholder: "Flint está respondendo…" };
  if (input.stage === "idle") {
    return { disabled: false, placeholder: "Qual desafio vamos trabalhar?" };
  }
  /* Os desfechos sem saída pelo campo vêm antes do gate: com a conexão caída não há
     stream para receber a retomada, e a ação que resolve está na timeline. */
  if (input.outcome === "disconnected") {
    return { disabled: true, placeholder: "Sem conexão com o motor. Reconecte para seguir." };
  }
  if (input.outcome === "interrupted") {
    return { disabled: true, placeholder: "Sessão interrompida. Rode de novo para seguir." };
  }
  if (input.outcome === "error") {
    return { disabled: true, placeholder: "A sessão falhou. Rode de novo para tentar outra vez." };
  }
  if (input.gate !== "none") {
    if (input.resuming) return { disabled: true, placeholder: "Retomando…" };
    return {
      disabled: false,
      placeholder:
        input.gate === "question"
          ? "Escolha no card ou responda aqui…"
          : "Aprove no card ou descreva um ajuste…",
    };
  }
  if (input.stage === "delivered") {
    return { disabled: false, placeholder: "Pergunte sobre o entregável…" };
  }
  /* Com o squad trabalhando o campo fica aberto (chat-da-sessao-v4, CHT-05): uma pergunta
     responde sobre as fases prontas; um contexto novo entra na próxima fase que ainda não
     começou. O motor decide o destino e diz o que fez. */
  return {
    disabled: false,
    placeholder: "Pergunte sobre as fases prontas ou acrescente contexto para as próximas…",
  };
}
