import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { useMutation } from "@/hooks/use-mutation";
import type { GroupObjective } from "@/providers/ReviewContext";
import type { QuestionnaireBlock } from "@/mocks";
import { trimHyphens } from "@/lib/slugify";
import { questionarioApi, type RoteiroEstruturado } from "../services/questionario-api";
import { getPesquisaId } from "../services/setup-session";

/** Converte um título de bloco em slug curto e estável para compor o id. */
function slug(titulo: string): string {
  return trimHyphens(
    titulo
      .toLowerCase()
      .normalize("NFD")
      .replaceAll(/[̀-ͯ]/g, "")
      .replaceAll(/[^a-z0-9]+/g, "-"),
  );
}

export interface QuestionarioGerado {
  blocks: QuestionnaireBlock[];
  /**
   * Os mesmos objetivos recebidos, cada um com `foco`, `introducao` e `guia`
   * do roteiro do seu grupo — substituídos, nunca herdados de uma geração
   * anterior. Quem chama grava isto no review junto dos blocos.
   */
  objectives: GroupObjective[];
}

/** Copia o objetivo trocando o que veio do roteiro anterior pelo do novo. */
export function comRoteiro(o: GroupObjective, roteiro?: RoteiroEstruturado): GroupObjective {
  const { foco: _f, introducao: _i, guia: _g, ...base } = o;
  return {
    ...base,
    ...(roteiro?.foco ? { foco: roteiro.foco } : {}),
    ...(roteiro?.introducao ? { introducao: roteiro.introducao } : {}),
    ...(roteiro?.guia ? { guia: roteiro.guia } : {}),
  };
}

/**
 * Gera o questionário (1 chamada por grupo) e mapeia o roteiro estruturado da
 * API para os `QuestionnaireBlock` consumidos pela review (`scope = groupId`),
 * devolvendo também foco/introdução/guia de cada grupo.
 *
 * Em erro, o `useMutation` já dispara o toast e `mutate` resolve `undefined` —
 * o caller deve então não navegar e preservar os objetivos no step.
 */
export function useCriarQuestionario() {
  const { accessToken } = useAuth();
  // O grupo e o setup vivem no tenant do cliente selecionado (mjv-*).
  const { customerHeaders } = useTenantScope();

  return useMutation({
    mutationFn: async (
      objectives: GroupObjective[],
      /** Foco da pesquisa (card do 1º passo). É o mesmo para todos os grupos. */
      foco?: string,
    ): Promise<QuestionarioGerado> => {
      if (!accessToken) throw new Error("Não autenticado");

      // Um id POR GRUPO, resolvido dentro do map: cada pesquisa é de um grupo
      // só, então o custo do roteiro do grupo B tem de ficar na pesquisa de B.
      // Com um id por sessão, os três roteiros iam para a primeira pesquisa
      // iniciada. `getPesquisaId` é memoizada — regerações não pedem id novo.
      const roteiros = await Promise.all(
        objectives.map(async (o) => {
          const pesquisaId = await getPesquisaId(o.groupId, accessToken, customerHeaders);
          return questionarioApi.gerar(
            accessToken,
            {
              objetivo: o.objetivo,
              grupo_id: o.groupId,
              grupo_nome: o.nome,
              contexto: o.contextFileNames,
              ...(foco ? { foco } : {}),
              pesquisa_id: pesquisaId,
            },
            customerHeaders,
          );
        }),
      );

      const blocks = objectives.flatMap((o, gi) =>
        (roteiros[gi]?.blocos ?? []).map((b, i) => ({
          id: `${o.groupId}-${i}-${slug(b.titulo_bloco)}`,
          label: b.titulo_bloco,
          questions: b.perguntas,
          scope: o.groupId,
        })),
      );
      return { blocks, objectives: objectives.map((o, gi) => comRoteiro(o, roteiros[gi])) };
    },
    errorMessage: "Não foi possível gerar o questionário. Tente novamente.",
  });
}
