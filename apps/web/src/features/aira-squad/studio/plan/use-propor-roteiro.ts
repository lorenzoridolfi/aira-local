import { useCallback, useMemo } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { listSquadSessions } from "../../lib/squad-engine";
import { ensaiarRoteiroDeChat, proporRoteiroDeChat } from "../lib/studio-api";
import type {
  LinhaProposta,
  PedidoDoRoteiro,
  ResultadoDoEnsaio,
  SessaoDoEnsaio,
} from "../lib/roteiro-de-chat";

export type ProporRoteiro = (pedido: PedidoDoRoteiro) => Promise<LinhaProposta[]>;

/** O ensaio do roteiro, pronto para o cartão: as sessões concluídas do squad e a chamada. */
export interface EnsaioDoRoteiro {
  listarSessoes: () => Promise<SessaoDoEnsaio[]>;
  ensaiar: (sessionId: string, linhas: LinhaProposta[]) => Promise<ResultadoDoEnsaio[]>;
}

/**
 * A chamada à Flint pelo roteiro de chat (29/10), com o token de quem autora. O cartão
 * do bloco 5 recebe a função pronta e não sabe de token nem de rota: é o que deixa o
 * cartão se testar com um dublê, como o `propor` do bloco 1 (`ProporDoMotorProvider`).
 *
 * `null` sem sessão de autenticação: sem token nada chega ao motor, e o cartão não
 * tenta propor sozinho, só mostra o botão.
 */
export function useProporRoteiroDeChat(slug: string): ProporRoteiro | null {
  const { accessToken } = useAuth();
  const propor = useCallback<ProporRoteiro>(
    (pedido) => proporRoteiroDeChat(slug, pedido, accessToken),
    [slug, accessToken],
  );
  return accessToken ? propor : null;
}

/**
 * O ensaio do roteiro (29/10): as sessões concluídas deste squad, no balde do cliente
 * escolhido, e a chamada que roda as linhas contra uma delas. `null` sem token ou sem
 * cliente: sem um dos dois não há de qual balde ler as sessões.
 */
export function useEnsaioDoRoteiro(slug: string): EnsaioDoRoteiro | null {
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  return useMemo(() => {
    if (!accessToken || !currentTenantId) return null;
    return {
      listarSessoes: async () =>
        (await listSquadSessions(accessToken, currentTenantId))
          .filter((s) => s.squad_slug === slug && s.status === "done")
          .map((s) => ({ id: s.id, desafio: s.challenge, criada: s.created })),
      ensaiar: (sessionId, linhas) =>
        ensaiarRoteiroDeChat(slug, sessionId, linhas, accessToken, currentTenantId),
    };
  }, [slug, accessToken, currentTenantId]);
}
