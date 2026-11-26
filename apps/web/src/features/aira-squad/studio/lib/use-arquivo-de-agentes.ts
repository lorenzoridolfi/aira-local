/**
 * O arquivo de agentes do Squad Studio: a lista dos arquivados e os gestos de arquivar,
 * restaurar e excluir de vez, um a um ou em lote (porte do `a65fdb4` da flint-squads).
 *
 * O par de `use-arquivo-de-squads.ts`, na mesma ordem "escreve na rota, DEPOIS despacha".
 * Duas regras próprias do agente, ambas do servidor:
 *
 * - **Em uso não arquiva.** A rota recusa (409 `referenciado_por`) o agente que a versão
 *   vigente de um squad ativo escala. A recusa volta como `recusas`, com os squads, para a
 *   tela dizer onde desfazer o vínculo (a loja do Studio não sabe o elenco do banco).
 * - **Escalado não se exclui.** Excluir de vez recusa (409) enquanto alguma versão de
 *   squad, mesmo arquivado, escala o agente; o toast diz quais.
 *
 * Toda escrita bem-sucedida chama `aoMudar`, que relê a lista da aba (a de
 * `/squad/v1/participants` não sabe do arquivo).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import useFetch from "@/hooks/use-fetch";
import { useAuth } from "@/providers/AuthProvider";

import * as arquivoApi from "./agentes-arquivo-api";
import { arquivarAgente, bloqueadoresDe, restaurarAgente, type Bloqueador } from "./agents-api";
import { type ArquivoDoAgente, useStudioStore } from "./studio-store";

function paraOStore(res: arquivoApi.AgenteArquivadoV3[]): ArquivoDoAgente[] {
  return (res ?? []).map((r) => ({
    slug: r.slug,
    name: r.name,
    description: r.description ?? "",
    archivedAt: r.archived_at,
    noBanco: true,
  }));
}

/** O que o arquivo precisa saber de um agente. */
export interface AgenteDoArquivo {
  slug: string;
  name: string;
  description?: string;
}

/** Um agente que a rota não deixou arquivar, e os squads que o escalam. */
export interface RecusaPorUso {
  agente: AgenteDoArquivo;
  quem: Bloqueador[];
}

export interface ResultadoDoArquivo {
  /** Os slugs que saíram da lista. */
  feitos: string[];
  /** Os recusados por uso (409 `referenciado_por`): quem chama mostra os squads. */
  recusas: RecusaPorUso[];
}

export interface ArquivoDeAgentes {
  arquivados: ArquivoDoAgente[];
  ocupado: boolean;
  arquivar: (agentes: readonly AgenteDoArquivo[]) => Promise<ResultadoDoArquivo>;
  restaurar: (slug: string) => Promise<boolean>;
  /** Exclui de vez os arquivados. Devolve os slugs que saíram. */
  excluirArquivados: (slugs: readonly string[]) => Promise<string[]>;
  /** Exclui agentes das abas de autoria: arquiva e exclui em seguida. */
  excluirDoAcervo: (agentes: readonly AgenteDoArquivo[]) => Promise<ResultadoDoArquivo>;
}

const contagem = (n: number, um: string, varios: string) => (n === 1 ? um : `${n} ${varios}`);

type Arquivou = { noBanco: boolean } | { quem: Bloqueador[] } | null;

export function useArquivoDeAgentes(
  { ativo = true, aoMudar }: { ativo?: boolean; aoMudar?: () => void } = {},
): ArquivoDeAgentes {
  const { accessToken: token } = useAuth();
  const { state, dispatch } = useStudioStore();
  const [chave, setChave] = useState(0);
  const [ocupado, setOcupado] = useState(false);

  const { data } = useFetch<ArquivoDoAgente[], arquivoApi.AgenteArquivadoV3[]>(
    ativo ? arquivoApi.AGENTES_ARQUIVADOS_PATH : null,
    paraOStore,
    chave,
  );
  useEffect(() => {
    if (data) dispatch({ type: "agentes-arquivados/loaded", arquivados: data });
  }, [data, dispatch]);

  const mudou = useCallback(() => {
    setChave((n) => n + 1);
    aoMudar?.();
  }, [aoMudar]);

  /* Um só, sem toast de sucesso. `{quem}` = recusado por uso; `null` = outra falha (o
     toast já saiu). */
  const arquivarUm = useCallback(
    async (agente: AgenteDoArquivo): Promise<Arquivou> => {
      try {
        let noBanco = true;
        try {
          await arquivarAgente(agente.slug, token);
        } catch (e) {
          const quem = bloqueadoresDe(e);
          if (quem.length) return { quem };
          if (!arquivoApi.agenteForaDoBanco(e)) throw e;
          const noArquivo = await arquivoApi.listarAgentesArquivados(token).catch(() => []);
          noBanco = noArquivo.some((a) => a.slug === agente.slug);
        }
        dispatch({
          type: "agent/archive",
          arquivo: {
            slug: agente.slug,
            name: agente.name.trim() || agente.slug,
            description: agente.description ?? "",
            archivedAt: new Date().toISOString(),
            noBanco,
          },
        });
        return { noBanco };
      } catch (e) {
        toast.error(arquivoApi.erroDoArquivoDeAgente(e, "arquivar"));
        return null;
      }
    },
    [dispatch, token],
  );

  const apagar = useCallback(
    async (slug: string, noBanco: boolean): Promise<boolean> => {
      try {
        if (noBanco) await arquivoApi.excluirAgente(slug, token);
        dispatch({ type: "agent/purge", slug });
        return true;
      } catch (e) {
        toast.error(arquivoApi.erroDoArquivoDeAgente(e, "excluir"));
        return false;
      }
    },
    [dispatch, token],
  );

  const comOcupado = useCallback(async <T,>(gesto: () => Promise<T>): Promise<T> => {
    setOcupado(true);
    try {
      return await gesto();
    } finally {
      setOcupado(false);
    }
  }, []);

  const arquivar = useCallback(
    (agentes: readonly AgenteDoArquivo[]) =>
      comOcupado(async () => {
        const resultados = await Promise.all(agentes.map((a) => arquivarUm(a)));
        const feitos: string[] = [];
        const recusas: RecusaPorUso[] = [];
        agentes.forEach((agente, i) => {
          const r = resultados[i];
          if (r && "quem" in r) recusas.push({ agente, quem: r.quem });
          else if (r) feitos.push(agente.slug);
        });
        if (feitos.length > 0) {
          mudou();
          toast.success(contagem(feitos.length, "Agente arquivado", "agentes arquivados"));
        }
        return { feitos, recusas };
      }),
    [arquivarUm, comOcupado, mudou],
  );

  const restaurar = useCallback(
    (slug: string) =>
      comOcupado(async () => {
        const arquivo = state.agentesArquivados[slug];
        if (!arquivo) return false;
        try {
          if (arquivo.noBanco) await restaurarAgente(slug, token);
          dispatch({ type: "agent/restore", slug });
          mudou();
          toast.success("Agente restaurado");
          return true;
        } catch (e) {
          toast.error(arquivoApi.erroDoArquivoDeAgente(e, "restaurar"));
          return false;
        }
      }),
    [comOcupado, dispatch, mudou, state.agentesArquivados, token],
  );

  const excluirArquivados = useCallback(
    (slugs: readonly string[]) =>
      comOcupado(async () => {
        const alvos = slugs.filter((s) => s in state.agentesArquivados);
        const resultados = await Promise.all(
          alvos.map((s) => apagar(s, state.agentesArquivados[s].noBanco)),
        );
        const feitos = alvos.filter((_, i) => resultados[i]);
        if (feitos.length > 0) {
          mudou();
          toast.success(contagem(feitos.length, "Agente excluído", "agentes excluídos"));
        }
        return feitos;
      }),
    [apagar, comOcupado, mudou, state.agentesArquivados],
  );

  const excluirDoAcervo = useCallback(
    (agentes: readonly AgenteDoArquivo[]) =>
      comOcupado(async () => {
        const recusas: RecusaPorUso[] = [];
        const resultados = await Promise.all(
          agentes.map(async (agente) => {
            const r = await arquivarUm(agente);
            if (r === null) return false;
            if ("quem" in r) {
              recusas.push({ agente, quem: r.quem });
              return false;
            }
            return apagar(agente.slug, r.noBanco);
          }),
        );
        const feitos = agentes.filter((_, i) => resultados[i]).map((a) => a.slug);
        /* Um que arquivou e não apagou fica no arquivo: as duas listas precisam vê-lo. */
        mudou();
        if (feitos.length > 0) {
          toast.success(contagem(feitos.length, "Agente excluído", "agentes excluídos"));
        }
        return { feitos, recusas };
      }),
    [apagar, arquivarUm, comOcupado, mudou],
  );

  const arquivados = useMemo(
    () =>
      Object.values(state.agentesArquivados).sort((a, b) =>
        a.name.localeCompare(b.name, "pt-BR"),
      ),
    [state.agentesArquivados],
  );

  return { arquivados, ocupado, arquivar, restaurar, excluirArquivados, excluirDoAcervo };
}
