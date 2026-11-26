/**
 * O histórico do chat de uma sessão como itens da timeline (chat-da-sessao-v4, CHT-18).
 *
 * `GET /chat` devolve as falas com o momento, o destino e o efeito que o chat deu a cada
 * uma. A sala mostra cada fala como mensagem e, quando a resposta propôs refazer, o card
 * da proposta logo depois dela: pendente enquanto nenhuma fala posterior diz que a versão
 * começou (`efeito.run_derivado` com o mesmo `proposta_id`), confirmado com a versão quando
 * diz. Contexto novo com a sessão em curso traz o card de escolha (pausar-sessao, CTX-07)
 * com o estado ao vivo que o motor lê (`pendente` volta aberto; `escolhido` mostra a opção;
 * `expirado` fecha). Ajuste de gate e contexto aceito já estão ditos no texto da resposta.
 *
 * Função pura: o `CanvasView` só a chama ao abrir uma sessão do histórico.
 */

import type { Message } from "@/features/workspaces/types";

import type { HubChatItem } from "../types";
import { escolhaContextoDoEfeito, propostaDoEfeito, type SquadChatMessage } from "./squad-engine";

/** A versão que uma fala diz ter começado para a proposta `propostaId`, se disser. */
function versaoIniciadaPara(mensagem: SquadChatMessage, propostaId: string): number | null {
  const raw = mensagem.efeito?.run_derivado;
  if (!raw || typeof raw !== "object") return null;
  const iniciada = raw as Record<string, unknown>;
  if (iniciada.proposta_id !== propostaId) return null;
  return typeof iniciada.versao === "number" ? iniciada.versao : 0;
}

export function itensDoHistorico(
  mensagens: SquadChatMessage[],
  construirMensagem: (role: Message["role"], content: string) => Message,
): HubChatItem[] {
  const itens: HubChatItem[] = [];
  mensagens.forEach((m, i) => {
    itens.push({ kind: "message", message: construirMensagem(m.role, m.text) });
    const contexto = escolhaContextoDoEfeito(m.efeito ?? null);
    if (contexto) itens.push({ kind: "context-choice", id: contexto.id, contexto });
    const proposta = propostaDoEfeito(m.efeito ?? null);
    if (!proposta) return;
    const versao = mensagens
      .slice(i + 1)
      .map((depois) => versaoIniciadaPara(depois, proposta.id))
      .find((v): v is number => v !== null);
    itens.push(
      versao === undefined
        ? { kind: "proposal", id: proposta.id, proposta, status: "pending" }
        : { kind: "proposal", id: proposta.id, proposta, status: "confirmed", versao: versao || undefined },
    );
  });
  return itens;
}
