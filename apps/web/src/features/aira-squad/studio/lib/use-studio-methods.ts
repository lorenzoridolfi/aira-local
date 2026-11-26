/**
 * O catálogo de métodos que o seletor da ficha oferece — os itens COMPARTILHADOS
 * (`shared: true`) de `GET /squad/v1/methods`, a mesma rota da estante — uma chamada só para
 * o seletor e para a aba Métodos.
 *
 * Hook próprio, e não uma leitura a mais dentro do de agentes (TD-7): o repertório do
 * agente é um VÍNCULO para um card que vive na biblioteca de métodos, e as duas coisas
 * mudam por motivos diferentes — é este módulo que a spec `studio-metodos-crud` vai
 * estender com as escritas.
 *
 * ⚠ **Só leitura** (D-3). Cadastrar método é gesto da aba Métodos; abrir uma escrita aqui
 * daria à ficha uma porta que a aba ainda não tem, e o acervo é compartilhado.
 *
 * Passa pelo `useFetch` pela razão de sempre: a dedup por `url::token::invalidateKey` é o
 * que impede o double-invoke do StrictMode de virar duas requisições.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import useFetch from "@/hooks/use-fetch";
import { useMutation } from "@/hooks/use-mutation";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";

import type { AgentMethodOption } from "../../components/PickMethodDialog";
import { baixarTexto } from "../../lib/download";
import { cardParaBaixar } from "../shelf/method-card";
import * as api from "./methods-api";
import { loadModulosCorpus } from "./modulos";
import { useStudioStore } from "./studio-store";
import type { StudioMethod } from "./studio-types";

/**
 * Função PURA: a resposta da estante como o `PickMethodDialog` a pede — só os métodos do
 * acervo COMPARTILHADO. O agente é compartilhado e só declara método compartilhado (D-13):
 * com um cliente selecionado a estante soma os métodos dele (`shared: false`), e oferecê-los
 * no seletor criaria um vínculo que a gravação do agente recusa.
 *
 * `description` chega `string | null` e vira `""` aqui, na FRONTEIRA: o diálogo usa o
 * texto em `toLowerCase()` na busca e em `&&` na renderização, e um `null` atravessando
 * faria a busca lançar. Exportada para o teste medir o mapeamento sem montar hook.
 */
export function catalogoDaEstante(res: api.RespostaDaEstante): AgentMethodOption[] {
  return (res ?? [])
    .filter((m) => m.shared !== false)
    .map((m) => ({ slug: m.slug, name: m.name, description: m.description ?? "" }));
}

export interface CatalogoDeMetodos {
  methods: AgentMethodOption[];
  loading: boolean;
  error: string | null;
}

/* Vazio com identidade estável: um `?? []` inline criaria um array novo a cada render, e
   o `useMemo` de quem o recebe re-executaria à toa. */
const NENHUM: AgentMethodOption[] = [];

/**
 * `versao` é a `EstanteDeMetodos.versao` de quem também monta a estante: criar ou apagar um
 * método lá re-busca o catálogo aqui. Sem ela, o seletor da ficha — montado na mesma tela que
 * a aba Métodos — só veria o método novo depois de um F5.
 */
export function useStudioMethods(versao?: number): CatalogoDeMetodos {
  const { data, loading, error } = useFetch<AgentMethodOption[], api.RespostaDaEstante>(
    api.ESTANTE_DE_METODOS,
    catalogoDaEstante,
    versao,
  );
  return { methods: data ?? NENHUM, loading, error };
}


/* ═══════════════════════ A ESTANTE (aba Métodos) ═══════════════════════
 *
 * `GET /squad/v1/methods` + o "Criar método". A estante recorta pelo `x-customer-id` —
 * os métodos do cliente selecionado mais os compartilhados (sem cliente, só os compartilhados) —
 * e entrega também o `catalogo` (só os compartilhados), para a tela que monta a estante não
 * precisar de uma segunda chamada para o seletor.
 */

/**
 * A resposta da rota nos tipos do store. Função PURA, exportada para o teste.
 *
 * `description` chega `string | null` e vira `""` aqui, na fronteira: a busca da estante
 * faz `toLowerCase()` sobre ela. `generates` vem da rota desde 29/10 (Frente B, T10) e
 * vence, mesmo vazio; sem a chave (a rota de antes), o `gera:` da fixture
 * (`modulos-corpus.json`) segue sendo juntado aqui, como `loadStudioCorpus` fazia, para a
 * aba Componentes do detalhe continuar mostrando o vínculo.
 */
export function metodosDaEstante(res: api.RespostaDaEstante): StudioMethod[] {
  const { gera } = loadModulosCorpus();
  return (res ?? []).map((m) => {
    const generates = m.generates ?? gera[m.slug];
    return {
      slug: m.slug,
      name: m.name,
      kind: m.kind,
      modes: m.modes,
      description: m.description ?? "",
      ...(generates ? { generates } : {}),
    };
  });
}

export interface EstanteDeMetodos {
  methods: StudioMethod[];
  /** O catálogo do seletor da ficha, da MESMA resposta: só os compartilhados. */
  catalogo: AgentMethodOption[];
  loading: boolean;
  /** Frase de erro do CARREGAMENTO. As falhas de escrita saem por toast. */
  error: string | null;
  /** Sobe a cada escrita bem-sucedida. É o `invalidateKey` do catálogo (`useStudioMethods`). */
  versao: number;
  /** Alguma escrita em curso — trava o botão de criar contra o duplo clique. */
  salvando: boolean;
  /** Cria o método no acervo compartilhado. `undefined` = a rota recusou (o toast já saiu). */
  criarMetodo: (dados: api.MetodoNovo) => Promise<api.RespostaDaGravacao | undefined>;
  /** Grava o que a ficha editou (nome, tipo, descrição, modos). `true` = gravou e a estante
      recarrega · `false` = a rota recusou (o toast já saiu). */
  salvarMetodo: (metodo: StudioMethod) => Promise<boolean>;
  /** Quem usa o método — o aviso antes de apagar. `null` = a consulta falhou (toast já saiu). */
  consultarUso: (slug: string) => Promise<api.Bloqueador[] | null>;
  /** Arquiva o método. `[]` = arquivou (a estante recarrega) · lista cheia = recusado por
      uso, nada mudou · `null` = outra falha (toast já saiu). */
  apagarMetodo: (slug: string) => Promise<api.Bloqueador[] | null>;
  /** Baixa o card `<slug>.md`, corpo incluído. Falha sai por toast. */
  baixarMetodo: (slug: string) => Promise<void>;
}

const SEM_METODOS: StudioMethod[] = [];

/** A resposta como veio: os dois recortes (estante e catálogo) saem dela por `useMemo`. */
const crua = (res: api.RespostaDaEstante): api.RespostaDaEstante => res;

/**
 * A estante de métodos, ligada ao banco. Molde de `useStudioDossiers`: o `useFetch` traz a
 * lista, um efeito a despacha para o store (`methods/loaded`), e toda escrita recarrega no
 * sucesso em vez de remendar o store.
 *
 * ⚠ `customerHeaders` vai no `GET`, no uso e no `DELETE` — NÃO no `POST`. Criar grava sempre
 * no acervo compartilhado (D-13): o agente é compartilhado e só declara método compartilhado,
 * então um método criado no cliente nunca chegaria ao seletor da ficha. Sem `deferred` de
 * propósito: o mjv-admin sem cliente selecionado é um escopo legítimo de leitura (o tenant
 * MJV, D-12), e adiar deixaria a estante vazia.
 */
/** @param ativo `false` não lê: o compor só liga o acervo na aba que o mostra (`recursos-da-aba.ts`). */
export function useEstanteDeMetodos(ativo = true): EstanteDeMetodos {
  const { accessToken } = useAuth();
  const { customerHeaders } = useTenantScope();
  const { dispatch } = useStudioStore();
  const [chave, setChave] = useState(0);
  const recarregar = useCallback(() => setChave((n) => n + 1), []);

  const { data: resposta, loading, error } = useFetch<
    api.RespostaDaEstante,
    api.RespostaDaEstante
  >(ativo ? api.ESTANTE_DE_METODOS : null, crua, chave, customerHeaders);
  const data = useMemo(() => (resposta ? metodosDaEstante(resposta) : null), [resposta]);
  const catalogo = useMemo(
    () => (resposta ? catalogoDaEstante(resposta) : NENHUM),
    [resposta],
  );

  useEffect(() => {
    if (data) dispatch({ type: "methods/loaded", methods: data });
  }, [data, dispatch]);

  const criar = useMutation({
    mutationFn: (dados: api.MetodoNovo) => api.criarMetodo(dados, accessToken),
    successMessage: "Método criado",
    errorMessage: api.erroDoMetodo,
    onSuccess: recarregar,
  });

  /* Até 22/10 o Salvar da ficha só gravava na loja, embora o `PUT` existisse. */
  const [gravando, setGravando] = useState(false);
  const salvarMetodo = useCallback(
    async (metodo: StudioMethod): Promise<boolean> => {
      setGravando(true);
      try {
        await api.atualizarMetodo(
          metodo.slug,
          {
            name: metodo.name,
            kind: metodo.kind as api.MetodoNovo["kind"],
            description: metodo.description.trim() || null,
            modes: metodo.modes,
          },
          accessToken,
          customerHeaders,
        );
        toast.success("Método salvo");
        recarregar();
        return true;
      } catch (e) {
        toast.error(api.erroAoSalvarMetodo(e));
        return false;
      } finally {
        setGravando(false);
      }
    },
    [accessToken, customerHeaders, recarregar],
  );

  const consultarUso = useCallback(
    async (slug: string): Promise<api.Bloqueador[] | null> => {
      try {
        return await api.usoDoMetodo(slug, accessToken, customerHeaders);
      } catch (e) {
        toast.error(api.erroAoApagarMetodo(e));
        return null;
      }
    },
    [accessToken, customerHeaders],
  );

  /* Fora do `useMutation` pelo mesmo motivo do `apagarAgente` (`use-studio-agents.ts`):
     ele sempre dá toast no erro, e o 409 de uso precisa de DIÁLOGO nomeando quem usa. */
  const [apagando, setApagando] = useState(false);
  const apagarMetodo = useCallback(
    async (slug: string): Promise<api.Bloqueador[] | null> => {
      setApagando(true);
      try {
        await api.arquivarMetodo(slug, accessToken, customerHeaders);
        toast.success("Método apagado");
        recarregar();
        return [];
      } catch (e) {
        const quem = api.bloqueadoresDe(e);
        if (quem.length) return quem;
        toast.error(api.erroAoApagarMetodo(e));
        return null;
      } finally {
        setApagando(false);
      }
    },
    [accessToken, customerHeaders, recarregar],
  );

  /* A lista não traz `body` (de propósito — ver `listar_metodos`), então baixar busca a
     ficha na hora. Leitura: sem gate de papel, com o mesmo recorte de tenant da estante. */
  const baixarMetodo = useCallback(
    async (slug: string): Promise<void> => {
      try {
        const ficha = await api.lerMetodo(slug, accessToken, customerHeaders);
        baixarTexto(`${slug}.md`, cardParaBaixar(ficha), "text/markdown");
      } catch (e) {
        toast.error(api.erroAoBaixarMetodo(e));
      }
    },
    [accessToken, customerHeaders],
  );

  return {
    methods: data ?? SEM_METODOS,
    catalogo,
    loading,
    error,
    versao: chave,
    salvando: criar.isPending || apagando || gravando,
    criarMetodo: criar.mutate,
    salvarMetodo,
    consultarUso,
    apagarMetodo,
    baixarMetodo,
  };
}
