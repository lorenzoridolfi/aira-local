/**
 * A trava da sessão na sala: um usuário por vez (29/10, plano
 * `docs/planning/ai-squads-interacoes-do-chat.md`, §4).
 *
 * Ao abrir uma sessão a sala toma a trava (`POST /squad/v1/session/{id}/lock`) e a renova a
 * cada `RENOVA_A_CADA_MS` enquanto está na tela; ao sair, solta. Quem chega e a trava é
 * de outra pessoa recebe 423 e fica em `bloqueada`, com o nome de quem está lá: a sala
 * mostra o aviso no lugar da sessão.
 *
 * O que NÃO bloqueia: a própria trava numa segunda aba (o motor renova para o mesmo
 * `sub`), um motor que não conhece a rota (404) e qualquer falha de rede. A trava
 * protege o trabalho de duas pessoas ao mesmo tempo; não pode ser a razão de ninguém
 * ficar sem a sessão por um 500 do caminho.
 */

import { useEffect, useState } from "react";
import { lockSquadSession, SessaoEmEdicao, unlockSquadSession } from "./squad-engine";

/** O motor dá 90 s a cada tomada; três renovações cabem dentro, e uma perdida por rede
    não derruba a trava. */
export const RENOVA_A_CADA_MS = 30_000;

export type EstadoDaTrava =
  | { status: "sem-sessao" }
  | { status: "tomando" }
  | { status: "minha" }
  /** Aberta por outra pessoa: `porNome` é o que a tela diz ("Em edição por <nome>"). */
  | { status: "bloqueada"; porNome: string };

export interface TravaDaSessaoInput {
  /** A sessão aberta na URL; `null` na sala sem sessão (home, triagem). */
  sessionId: string | null;
  /** O nome de exibição de quem toma, para o card dos outros. */
  nome: string;
  token: string | null;
  customerId?: string | null;
  /** mjv-admin sem cliente escolhido: sem `x-customer-id` o motor resolveria outro
      balde. Espera, como o GET do detalhe. */
  deferred?: boolean;
}

export function useTravaDaSessao({
  sessionId,
  nome,
  token,
  customerId,
  deferred = false,
}: TravaDaSessaoInput): EstadoDaTrava {
  const [estado, setEstado] = useState<EstadoDaTrava>({ status: "sem-sessao" });

  useEffect(() => {
    if (!sessionId || deferred) {
      setEstado({ status: "sem-sessao" });
      return;
    }
    let viva = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    setEstado({ status: "tomando" });

    const tomar = async (): Promise<boolean> => {
      try {
        await lockSquadSession(sessionId, nome, token, customerId);
        if (viva) setEstado({ status: "minha" });
        return true;
      } catch (e) {
        if (!viva) return false;
        if (e instanceof SessaoEmEdicao) {
          setEstado({ status: "bloqueada", porNome: e.lock.owner_name || "outra pessoa" });
          return false;
        }
        // Motor sem a rota, rede, 500: a sessão segue aberta. Ver o cabeçalho.
        setEstado({ status: "minha" });
        return true;
      }
    };

    void tomar().then((minha) => {
      if (!viva || !minha) return;
      timer = setInterval(() => {
        void tomar().then((aindaMinha) => {
          /* Perdeu a trava no meio (a dela venceu e outra pessoa tomou): para de
             renovar; a tela já está em `bloqueada`. */
          if (!aindaMinha && timer) clearInterval(timer);
        });
      }, RENOVA_A_CADA_MS);
    });

    return () => {
      viva = false;
      if (timer) clearInterval(timer);
      // Sem esperar: quem sai não tem mais tela para receber a resposta, e o motor
      // responde 204 de qualquer forma. Soltar o que já não é seu não faz nada.
      void unlockSquadSession(sessionId, token, customerId).catch(() => {});
    };
    // `nome` fica fora das deps de propósito: ele não muda enquanto a sessão está aberta,
    // e refazer a trava por ele soltaria e retomaria sem motivo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, token, customerId, deferred]);

  return estado;
}
