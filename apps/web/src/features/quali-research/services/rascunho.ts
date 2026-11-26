import type { BlocoDoRoteiro } from "@/features/research/services/entrevistas-api";
import { pesquisasApi } from "./pesquisas-api";
import { getPesquisaId } from "./setup-session";

/**
 * Grava o questionário no rascunho da pesquisa do grupo, sobrescrevendo o que
 * havia. Best-effort: nunca rejeita. Sem id (setup fora do ar) ou com o
 * rascunho já iniciado, o questionário só não fica salvo antes do início — a
 * pesquisa leva os blocos da tela de qualquer jeito.
 *
 * O id é o mesmo da geração (`getPesquisaId` memoriza por grupo), então a
 * edição cai na mesma linha que a geração gravou.
 */
export async function gravarNoRascunho(
  grupoId: string,
  blocos: BlocoDoRoteiro[],
  token: string | null,
  customerHeaders?: Record<string, string>,
): Promise<void> {
  // O backend recusa questionário sem bloco; não há o que gravar.
  if (blocos.length === 0) return;
  try {
    const pesquisaId = await getPesquisaId(grupoId, token, customerHeaders);
    if (!pesquisaId) return;
    await pesquisasApi.salvarQuestionario(token, pesquisaId, blocos, customerHeaders);
  } catch {
    // Ver acima: perder esta gravação não pode atrapalhar a montagem.
  }
}
