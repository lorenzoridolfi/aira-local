/**
 * O acervo de dossiês, ligado ao banco.
 *
 * Carrega `GET /squad/v1/dossiers` e expõe as sete escritas. Este é o único lugar
 * do front que junta as duas metades: `dossiers-api.ts` é transporte puro e o store é
 * estado puro — a ordem "escreve na rota, DEPOIS despacha" mora aqui, e é ela que
 * garante que uma escrita recusada não deixe a tela mostrando o que o banco não tem.
 *
 * Mora na feature (e não em `src/hooks/`) de propósito: `src/hooks/` é fronteira 🟡 e
 * guarda o que todo o app usa. Isto é a tela de Dossiês do Estúdio, e só ela.
 *
 * Passa pelo `useFetch` (e não por um `useEffect` cru sobre `listarDossiers`) pela mesma
 * razão documentada em `use-library-agents.ts`: a dedup por chave
 * (`url::token::invalidateKey`) é o que impede o double-invoke do StrictMode de virar
 * duas requisições.
 */

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import useFetch from "@/hooks/use-fetch";
import { useMutation } from "@/hooks/use-mutation";
import { useAuth } from "@/providers/AuthProvider";

import * as api from "./dossiers-api";
import type { Bloqueador, DadosDaSlice, DadosDoDossie, RespostaDoAcervo } from "./dossiers-api";
import { useStudioStore } from "./studio-store";
import type { StudioDossier } from "./studio-types";

/* Vazio com identidade estável: um `?? []` inline criaria um array novo a cada render,
   e todo consumidor que o tivesse em deps re-executaria à toa. */
const SEM_DOSSIES: StudioDossier[] = [];

/**
 * A resposta da rota nos tipos do store.
 *
 * A lista da v1 (array cru, snake_case) passa primeiro por `acervoDaLista`, o tradutor
 * único de `dossiers-api.ts`. Depois, duas normalizações, as duas na FRONTEIRA (e não no
 * tipo do store): `updatedAt` chega `string | null` e vira `""` aqui, porque a ordenação da lista compara strings
 * e um `null` no meio a faria lançar; e `body` nasce ausente, porque a listagem não o
 * traz. Normalizar aqui deixa o resto do front com um tipo que não pede `if` em toda
 * leitura.
 */
function paraOStore(res: RespostaDoAcervo): StudioDossier[] {
  return api.acervoDaLista(res).map((d) => ({
    slug: d.slug,
    name: d.name,
    description: d.description,
    origin: d.origin,
    updatedAt: d.updatedAt ?? "",
    slices: d.slices.map((s) => ({
      slice: s.slice,
      filename: s.filename,
      ordinal: s.ordinal,
      size: s.size,
      updatedAt: s.updatedAt ?? "",
      sources: s.sources,
      description: s.description,
    })),
  }));
}

export interface AcervoDeDossies {
  dossiers: StudioDossier[];
  loading: boolean;
  /** Frase de erro do CARREGAMENTO. As falhas de escrita saem por toast. */
  error: string | null;
  /** Re-busca o acervo. Toda escrita já a chama sozinha no sucesso. */
  recarregar: () => void;
  /** Alguma escrita em curso — trava os botões que não podem repetir. */
  salvando: boolean;

  criarDossie: (slug: string, dados: DadosDoDossie) => Promise<unknown>;
  renomearDossie: (slug: string, dados: DadosDoDossie) => Promise<unknown>;
  restaurarDossie: (slug: string) => Promise<unknown>;
  salvarSlice: (slug: string, filename: string, dados: DadosDaSlice) => Promise<unknown>;
  /** O texto de um PDF ou Office, extraído no servidor; lança com a frase da tela. */
  extrairTexto: (file: File) => Promise<string>;
  moverSlice: (slug: string, filename: string, para: string) => Promise<unknown>;

  /** Arquiva a pasta. Devolve os BLOQUEADORES quando o servidor recusa por uso — ver
      o comentário de `arquivar` sobre por que estas duas não passam por `useMutation`. */
  apagarDossie: (slug: string) => Promise<Bloqueador[]>;
  apagarSlice: (slug: string, filename: string) => Promise<Bloqueador[]>;

  /** Busca o corpo de um documento e o guarda no store. `false` = não deu. */
  carregarCorpo: (slug: string, filename: string) => Promise<boolean>;
}

/** @param ativo `false` não lê: o compor só liga o acervo na aba que o mostra (`recursos-da-aba.ts`). */
export function useStudioDossiers(ativo = true): AcervoDeDossies {
  const { accessToken } = useAuth();
  const { state, dispatch } = useStudioStore();
  /* A chave de invalidação do `useFetch`: toda escrita bem-sucedida a incrementa, e o
     acervo volta do servidor. Recarregar em vez de remendar o store é o que mantém a
     tela igual ao banco — o servidor numera ordinais, versiona e arquiva em cascata, e
     espelhar essas três regras no cliente seria escrevê-las duas vezes. */
  const [chave, setChave] = useState(0);
  const recarregar = useCallback(() => setChave((n) => n + 1), []);

  const { data, loading, error } = useFetch<StudioDossier[], RespostaDoAcervo>(
    ativo ? api.ACERVO_DE_DOSSIES : null,
    paraOStore,
    chave,
  );

  /* O despacho vive num efeito, e não dentro da `mapperFn` do `useFetch`: a mapperFn
     roda no `.then` da resposta, e despachar de lá seria efeito escondido num tradutor
     de tipos — quem lesse `paraOStore` não veria o store mudar. */
  useEffect(() => {
    if (data) dispatch({ type: "dossiers/loaded", dossiers: data });
  }, [data, dispatch]);

  const token = accessToken;

  const criar = useMutation({
    mutationFn: (slug: string, dados: DadosDoDossie) => api.criarDossie(slug, dados, token),
    successMessage: "Dossiê criado",
    errorMessage: api.erroDoDossie,
    onSuccess: recarregar,
  });

  const renomear = useMutation({
    mutationFn: (slug: string, dados: DadosDoDossie) => api.editarDossie(slug, dados, token),
    successMessage: "Dossiê atualizado",
    errorMessage: api.erroDoDossie,
    onSuccess: recarregar,
  });

  const restaurar = useMutation({
    mutationFn: (slug: string) => api.restaurarDossie(slug, token),
    successMessage: "Dossiê restaurado",
    errorMessage: api.erroDoDossie,
    onSuccess: recarregar,
  });

  const salvarDoc = useMutation({
    mutationFn: (slug: string, filename: string, dados: DadosDaSlice) =>
      api.gravarSlice(slug, filename, dados, token),
    successMessage: (r: api.RespostaDaSliceGravada) =>
      r.acao === "inalterado" ? "Nada mudou no documento" : "Documento salvo",
    errorMessage: api.erroDoDossie,
    /* O corpo gravado entra no store ANTES da recarga. A lista não traz `body`, e o
       `dossiers/loaded` preserva o corpo que já estava lá quando `updatedAt` não muda —
       e a rota manda `updated_at` nulo por slice, então ele nunca muda. Sem isto, a tela
       seguia com o texto de antes da gravação até um F5. */
    onSuccess: (_r, slug, filename, dados) => {
      dispatch({ type: "slice/body-loaded", dossierSlug: slug, filename, body: dados.body });
      recarregar();
    },
  });

  const moverDoc = useMutation({
    mutationFn: (slug: string, filename: string, para: string) =>
      api.moverSlice(slug, filename, para, token),
    successMessage: "Documento movido",
    errorMessage: api.erroDoDossie,
    onSuccess: recarregar,
  });

  /**
   * As duas de ARQUIVAR, à mão.
   *
   * ⚠ **Elas não passam por `useMutation` porque o `useMutation` sempre dá toast no
   * erro**, e a recusa que importa aqui — 409 com `referenciado_por` — precisa de um
   * DIÁLOGO que nomeie os agentes (R25), com a lista inteira e um "OK" que a pessoa
   * lê. Os dois juntos diriam a mesma coisa duas vezes, e o toast ainda ofereceria
   * "Tentar de novo" para um gesto que vai ser recusado de novo enquanto o vínculo
   * existir.
   *
   * Devolvem a lista de bloqueadores: vazia significa que arquivou. Os outros erros
   * viram toast aqui mesmo — eles não têm nada a nomear.
   */
  const arquivar = useCallback(
    async (chamada: () => Promise<void>): Promise<Bloqueador[]> => {
      try {
        await chamada();
        recarregar();
        return [];
      } catch (e) {
        const bloqueadores = api.bloqueadoresDe(e);
        if (!bloqueadores.length) toast.error(api.erroDoDossie(e));
        return bloqueadores;
      }
    },
    [recarregar],
  );

  const apagarDossie = useCallback(
    (slug: string) => arquivar(() => api.arquivarDossie(slug, token)),
    [arquivar, token],
  );

  const apagarSlice = useCallback(
    (slug: string, filename: string) =>
      arquivar(() => api.arquivarSlice(slug, filename, token)),
    [arquivar, token],
  );

  /* Leitura sob demanda, fora do `useFetch`: a URL muda a cada documento aberto, e o
     `useFetch` guarda UM recurso por chamada. Não recarrega o acervo no sucesso — só o
     corpo mudou, e re-buscar a lista inteira para preencher um texto desfaria o motivo
     de o `body` ser preguiçoso. */
  const carregarCorpo = useCallback(
    async (slug: string, filename: string): Promise<boolean> => {
      try {
        const res = await api.lerSlice(slug, filename, token);
        dispatch({
          type: "slice/body-loaded",
          dossierSlug: slug,
          filename,
          body: res.body,
        });
        return true;
      } catch (e) {
        toast.error(api.erroDoDossie(e));
        return false;
      }
    },
    [dispatch, token],
  );

  const extrairTexto = useCallback((file: File) => api.extrairTexto(file, token), [token]);

  return {
    dossiers: state.dossiers.length ? state.dossiers : SEM_DOSSIES,
    loading,
    error,
    recarregar,
    salvando:
      criar.isPending ||
      renomear.isPending ||
      restaurar.isPending ||
      salvarDoc.isPending ||
      moverDoc.isPending,
    criarDossie: criar.mutate,
    renomearDossie: renomear.mutate,
    restaurarDossie: restaurar.mutate,
    salvarSlice: salvarDoc.mutate,
    extrairTexto,
    moverSlice: moverDoc.mutate,
    apagarDossie,
    apagarSlice,
    carregarCorpo,
  };
}
