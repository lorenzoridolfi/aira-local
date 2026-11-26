import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { useReview } from "@/providers/ReviewContext";
import { ApiError } from "@/lib/api";
import { COPY } from "@/lib/ui/copy";
import type { QuestionnaireBlock } from "@/mocks";
import { gerarPesquisa } from "@/features/research/services/entrevistas-gerar-sse";
import { getPesquisaId, resetPesquisaId } from "@/features/quali-research/services/setup-session";
import { focoDoTemplate } from "@/features/quali-research/templates";
import { lerLimiteCapacidade } from "@/features/synthetic-users/lib/limite-capacidade";
import { blocksToRoteiro } from "../lib/blocks-to-roteiro";

export interface IniciarPesquisaArgs {
  blocks: QuestionnaireBlock[];
  /** Grupo ativo — filtra os blocos do roteiro. */
  scope: string;
  nome: string;
  personaIds: string[];
}

/**
 * Rótulo da sub-etapa por fase do stream. O banner de progresso e o botão
 * "Iniciar pesquisa" leem o mesmo valor (`processingMeta.subEtapaLabel`).
 */
const LABEL_POR_FASE: Record<"geracao" | "sintese" | "sintese_geral", string> = {
  geracao: COPY.loading.interviewing,
  sintese: COPY.loading.synthesizing,
  sintese_geral: COPY.loading.executiveSynthesis,
};

function mensagemDeErro(e: unknown): string {
  // Antes do 422 genérico: o teto "Pesquisas quali" também responde 422.
  const limite = lerLimiteCapacidade(e);
  if (limite) return limite;
  if (e instanceof ApiError) {
    if (e.status === 422) {
      return "O questionário é inválido ou está vazio. Revise as perguntas e tente novamente.";
    }
    return "Não foi possível iniciar a pesquisa. Tente novamente.";
  }
  return "Falha de conexão ao iniciar a pesquisa. Tente novamente.";
}

/**
 * Orquestra o clique em "Iniciar pesquisa": monta o roteiro, dispara
 * `POST /personas/entrevistas/v2/gerar` e consome o stream SSE único,
 * capturando `entrevista_id` + resultado final (evento `resultado`) e
 * navegando para os resultados ao concluir. Trata erros tolerantes
 * (evento `error`) e fatais (exceção), aborta no unmount e evita disparo
 * concorrente.
 */
export function useIniciarPesquisa() {
  const { accessToken } = useAuth();
  // O mesmo cliente das listagens: as personas escolhidas e o setup são dele.
  const { customerHeaders } = useTenantScope();
  const { review, setEntrevistaId, setEntrevistaResultado, beginProcessing, updateProcessing, endProcessing } = useReview();
  const navigate = useNavigate();

  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  // Aborta o stream em andamento se o componente desmontar.
  useEffect(() => () => abortRef.current?.abort(), []);

  const iniciar = useCallback(
    async (args: IniciarPesquisaArgs) => {
      if (runningRef.current) return; // guard anti-duplo-disparo
      runningRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      const grupo = review?.groupObjectives?.find((g) => g.groupId === args.scope);
      const objetivo = grupo?.objetivo ?? "";
      // Foco do roteiro gerado; sem ele (questionário reaproveitado, review
      // antigo) o do card do setup — a mesma chave que o gerador recebeu.
      const foco = grupo?.foco ?? focoDoTemplate(review?.template);

      beginProcessing("interviews");

      try {
        // Já resolvido — o setup deste grupo abriu quando o roteiro foi gerado.
        // `undefined` (setup indisponível) não impede nada: o backend cunha um
        // id próprio e a pesquisa roda, só com o custo do roteiro separado.
        const pesquisaId = await getPesquisaId(args.scope, accessToken, customerHeaders);

        // Destino da navegação, já conhecido: o backend adota este id como
        // `entrevista_id`. Não dependemos mais do evento `iniciada` chegar — um
        // stream que morre depois de criar a entrevista ainda navega certo.
        //
        // O evento, quando chega, ainda tem a última palavra: nos casos em que
        // o backend REJEITA o id (não registrado, Redis fora, setup expirado)
        // ele cunha um `uuid4()` próprio, e só o evento sabe qual é.
        let entrevistaId: string | null = pesquisaId ?? null;

        for await (const ev of gerarPesquisa({
          nome: args.nome,
          objetivo,
          questionario: blocksToRoteiro(args.blocks, args.scope),
          personaIds: args.personaIds,
          pesquisaId,
          ...(foco ? { foco } : {}),
          ...(grupo?.introducao ? { introducao: grupo.introducao } : {}),
          ...(grupo?.guia ? { guia: grupo.guia } : {}),
          accessToken,
          customerHeaders,
          signal: controller.signal,
        })) {
          if (controller.signal.aborted) break;

          switch (ev.type) {
            case "iniciada":
              entrevistaId = ev.entrevista_id;
              setEntrevistaId(ev.entrevista_id);
              break;
            case "progress":
              updateProcessing(ev.pct ?? 0, {
                personaAtual: ev.current,
                totalPersonas: ev.total,
                personaNome: ev.persona_nome,
                subEtapaLabel: LABEL_POR_FASE[ev.fase],
              });
              break;
            case "resultado": {
              const { mapResultados } = await import("@/features/research/services/entrevistas-api");
              setEntrevistaResultado(mapResultados(ev as any));
              break;
            }
            case "error":
              // tolerante: não interrompe (stream pode continuar)
              toast.error(mensagemDeErro(ev.detail));
              break;
          }
        }

        endProcessing();
        navigate(entrevistaId ? `/quali/${entrevistaId}/research` : "/quali/research");
      } catch (e) {
        if (controller.signal.aborted) return; // unmount — encerra em silêncio
        endProcessing();
        toast.error(mensagemDeErro(e));
      } finally {
        runningRef.current = false;
        // Só o id DESTE grupo é esquecido: os dos outros grupos precisam
        // sobreviver, senão a pesquisa do grupo B nasce sem nenhum roteiro
        // embaixo — o bug que o reset global causava.
        //
        // Sem DELETE: este id acabou de ser adotado, e quem apaga a chave é o
        // backend, no fim da síntese. Descartá-la aqui tiraria uma pesquisa em
        // curso do controle dele.
        resetPesquisaId(args.scope);
      }
    },
    [accessToken, customerHeaders, review, setEntrevistaId, setEntrevistaResultado, beginProcessing, updateProcessing, endProcessing, navigate],
  );

  return { iniciar };
}
