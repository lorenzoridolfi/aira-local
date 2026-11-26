/**
 * O arquivo de squads do Squad Studio: a lista dos arquivados e os gestos de arquivar,
 * restaurar e excluir de vez, um a um ou em lote (porte do `a65fdb4` da flint-squads).
 *
 * Junta `squads-arquivo-api.ts` (transporte) e a loja (estado), na ordem "escreve na rota,
 * DEPOIS despacha" de `use-studio-agents.ts`: uma escrita recusada não deixa a tela
 * mostrando o que o banco não tem.
 *
 * **Banco primeiro, loja quando o banco não conhece.** A estante do Studio junta a v3 e os
 * squads criados na sessão, e a coluna ainda lê a fixture; nem todo slug dali existe no
 * `ai_crew`. Arquivar pede à rota; o 404 quer dizer "só a loja tem este squad" (ou outra
 * aba já o arquivou, o que a lista dos arquivados desempata), e então o arquivamento vale
 * para a aba, como toda edição de autoria em memória.
 *
 * Excluir de vez apaga o arquivado com todas as versões (o INV-10 abre para o squad
 * arquivado, `v4_0008_purge_archived`). Das abas de autoria, excluir é arquivar e excluir em
 * seguida, porque a rota só apaga arquivado.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import useFetch from "@/hooks/use-fetch";
import { useAuth } from "@/providers/AuthProvider";

import * as api from "./squads-arquivo-api";
import { type ArquivoDoSquad, useStudioStore } from "./studio-store";

/** O que o arquivo precisa saber de um squad: slug, nome (para o toast e a aba) e a
    descrição (para o card do arquivado que só o banco conhece). */
export interface SquadDoArquivo {
  slug: string;
  name: string;
  description: string;
}

function paraOStore(res: api.SquadArquivadoV3[]): ArquivoDoSquad[] {
  return (res ?? []).map((r) => ({
    slug: r.slug,
    name: r.name,
    description: r.description ?? "",
    archivedAt: r.archived_at,
    noBanco: true,
  }));
}

export interface ArquivoDeSquads {
  /** Do store, por nome: os do banco e os que só esta aba arquivou. */
  arquivados: ArquivoDoSquad[];
  /** Algum gesto em curso: trava os botões que não podem repetir. */
  ocupado: boolean;
  arquivar: (squad: SquadDoArquivo) => Promise<boolean>;
  /** Arquiva vários e diz quantos saíram num toast só. Devolve os slugs arquivados. */
  arquivarVarios: (squads: readonly SquadDoArquivo[]) => Promise<string[]>;
  restaurar: (slug: string) => Promise<boolean>;
  /** Exclui de vez os arquivados, em paralelo, num toast só. Devolve os slugs que saíram. */
  excluirArquivados: (slugs: readonly string[]) => Promise<string[]>;
  /** Exclui squads que não estão no arquivo: arquiva e exclui em seguida. */
  excluirDoAcervo: (squads: readonly SquadDoArquivo[]) => Promise<string[]>;
}

const contagem = (n: number, um: string, varios: string) => (n === 1 ? um : `${n} ${varios}`);

/** `ativo=false` não lê a lista dos arquivados (quem não autora não a vê). */
export function useArquivoDeSquads(ativo = true): ArquivoDeSquads {
  const { accessToken: token } = useAuth();
  const { state, dispatch } = useStudioStore();
  const [ocupado, setOcupado] = useState(false);

  /* A chave é a revisão do arquivo na loja: todo gesto a sobe, e a lista volta do banco. */
  const { data } = useFetch<ArquivoDoSquad[], api.SquadArquivadoV3[]>(
    ativo ? api.SQUADS_ARQUIVADOS_PATH : null,
    paraOStore,
    state.revisaoDoArquivo,
  );
  /* No efeito, e não na `mapperFn`: o mesmo motivo de `use-studio-agents.ts`. */
  useEffect(() => {
    if (data) dispatch({ type: "arquivados/loaded", arquivados: data });
  }, [data, dispatch]);

  /* Um só, sem toast de sucesso nem `ocupado`: o gesto de um e o de vários falam cada um
     uma vez. Devolve se o squad está no banco (`null` = a rota recusou; o toast já saiu). */
  const arquivarUm = useCallback(
    async (squad: SquadDoArquivo): Promise<boolean | null> => {
      try {
        let noBanco = true;
        try {
          await api.arquivarSquad(squad.slug, token);
        } catch (e) {
          if (!api.foraDoBanco(e)) throw e;
          /* O 404 também é o do squad que outra aba já arquivou: aí ele está no banco, e
             tratá-lo como só desta aba faria o restaurar pular a rota. */
          const noArquivo = await api.listarArquivados(token).catch(() => []);
          noBanco = noArquivo.some((a) => a.slug === squad.slug);
        }
        dispatch({
          type: "squad/archive",
          arquivo: {
            slug: squad.slug,
            name: squad.name.trim() || squad.slug,
            description: squad.description,
            archivedAt: new Date().toISOString(),
            noBanco,
          },
        });
        return noBanco;
      } catch (e) {
        toast.error(api.erroDoArquivo(e, "arquivar"));
        return null;
      }
    },
    [dispatch, token],
  );

  /* Um só, sem toast de sucesso. `noBanco` explícito para quem acabou de arquivar: o
     `state.arquivados` desta closure ainda não viu o despacho. */
  const apagar = useCallback(
    async (slug: string, noBanco: boolean): Promise<boolean> => {
      try {
        if (noBanco) await api.excluirSquad(slug, token);
        dispatch({ type: "squad/remove", slug });
        return true;
      } catch (e) {
        toast.error(api.erroDoArquivo(e, "excluir"));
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

  const arquivarVarios = useCallback(
    (squads: readonly SquadDoArquivo[]) =>
      comOcupado(async () => {
        const resultados = await Promise.all(squads.map((s) => arquivarUm(s)));
        const feitos = squads.filter((_, i) => resultados[i] !== null).map((s) => s.slug);
        if (feitos.length > 0) {
          const algumSoNaAba = resultados.some((r) => r === false);
          toast.success(contagem(feitos.length, "Squad arquivado", "squads arquivados"), {
            description: algumSoNaAba ? "O arquivamento vale nesta sessão do navegador." : undefined,
          });
        }
        return feitos;
      }),
    [arquivarUm, comOcupado],
  );

  const arquivar = useCallback(
    async (squad: SquadDoArquivo) => (await arquivarVarios([squad])).length === 1,
    [arquivarVarios],
  );

  const restaurar = useCallback(
    (slug: string) =>
      comOcupado(async () => {
        const arquivo = state.arquivados[slug];
        if (!arquivo) return false;
        try {
          if (arquivo.noBanco) await api.restaurarSquad(slug, token);
          dispatch({ type: "squad/restore", slug });
          toast.success("Squad restaurado");
          return true;
        } catch (e) {
          toast.error(api.erroDoArquivo(e, "restaurar"));
          return false;
        }
      }),
    [comOcupado, dispatch, state.arquivados, token],
  );

  const excluirArquivados = useCallback(
    (slugs: readonly string[]) =>
      comOcupado(async () => {
        /* Só o que ainda está no arquivo: um marcado pode ter sido restaurado pela ficha. */
        const alvos = slugs.filter((s) => s in state.arquivados);
        /* Em paralelo: cada exclusão é uma transação própria no servidor, e uma recusa não
           segura as outras (`apagar` já dá o toast dela). */
        const resultados = await Promise.all(
          alvos.map((s) => apagar(s, state.arquivados[s].noBanco)),
        );
        const feitos = alvos.filter((_, i) => resultados[i]);
        if (feitos.length > 0) {
          toast.success(contagem(feitos.length, "Squad excluído", "squads excluídos"));
        }
        return feitos;
      }),
    [apagar, comOcupado, state.arquivados],
  );

  const excluirDoAcervo = useCallback(
    (squads: readonly SquadDoArquivo[]) =>
      comOcupado(async () => {
        const resultados = await Promise.all(
          squads.map(async (s) => {
            const noBanco = await arquivarUm(s);
            if (noBanco === null) return false;
            return apagar(s.slug, noBanco);
          }),
        );
        const feitos = squads.filter((_, i) => resultados[i]).map((s) => s.slug);
        if (feitos.length > 0) {
          toast.success(contagem(feitos.length, "Squad excluído", "squads excluídos"));
        }
        return feitos;
      }),
    [apagar, arquivarUm, comOcupado],
  );

  const arquivados = useMemo(
    () =>
      Object.values(state.arquivados).sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [state.arquivados],
  );

  return {
    arquivados,
    ocupado,
    arquivar,
    arquivarVarios,
    restaurar,
    excluirArquivados,
    excluirDoAcervo,
  };
}
