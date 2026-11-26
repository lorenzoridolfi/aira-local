/**
 * O acervo de agentes, ligado ao banco.
 *
 * Carrega `GET /squad/v1/agents` e expõe as quatro escritas. É o único lugar do front que
 * junta as duas metades: `agents-api.ts` é transporte puro e o store é estado puro — a
 * ordem "escreve na rota, DEPOIS despacha" mora aqui, e é ela que garante que uma escrita
 * recusada não deixe a tela mostrando o que o banco não tem. Sem optimistic update.
 *
 * Mora na feature (e não em `src/hooks/`) de propósito: `src/hooks/` é fronteira 🟡 e
 * guarda o que todo o app usa. Isto é a aba Agentes do Estúdio, e só ela.
 *
 * Molde literal: `use-studio-dossiers.ts`, incluindo o escape do `useMutation` em
 * `apagarAgente`.
 *
 * ⚠ **Sem `customerHeaders`** — e a ausência é a regra, não um esquecimento. O acervo do
 * `ai_crew` é COMPARTILHADO (`tenant_id IS NULL`): os mesmos agentes servem todos os
 * clientes. É exatamente onde `use-studio-personas.ts` diverge — lá o dado é do cliente e
 * o header decide qual balde responde. Mandar um `x-customer-id` aqui não escoparia nada e
 * sugeriria um isolamento que não existe.
 */

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import useFetch from "@/hooks/use-fetch";
import { useMutation } from "@/hooks/use-mutation";
import { useAuth } from "@/providers/AuthProvider";

import { agenteDaFicha, agenteDoCracha, type AgenteComCru } from "./agent-ficha-v3";
import * as api from "./agents-api";
import type { AgentCorpoV3, AgentResumoV3, Bloqueador } from "./agents-api";
import { useStudioStore } from "./studio-store";
import type { StudioAgent } from "./studio-types";

const ACERVO = "/squad/v1/agents";

/* Vazio com identidade estável: um `?? []` inline criaria um array novo a cada render, e
   todo consumidor que o tivesse em deps re-executaria à toa. */
const SEM_AGENTES: StudioAgent[] = [];

/** O resumo da rota nos tipos do store. O que falta no resumo, e por quê, está em
    `agenteDoCracha`. */
function paraOStore(res: AgentResumoV3[]): StudioAgent[] {
  return (res ?? []).map((r) => agenteDoCracha(r));
}

export interface AcervoDeAgentes {
  /** Do STORE, não do `data` do fetch — o store é a única fonte da tela. */
  agents: StudioAgent[];
  loading: boolean;
  /** Frase de erro do CARREGAMENTO. As falhas de escrita saem por toast. */
  error: string | null;
  /** Re-busca o acervo. Toda escrita já a chama sozinha no sucesso. */
  recarregar: () => void;
  /**
   * Quantas vezes o acervo foi invalidado: sobe a cada escrita bem-sucedida (e a cada
   * `recarregar`), nunca numa recusada. É a chave que outras leituras do mesmo acervo usam
   * para recarregar junto. A lista de participantes (`useStudioParticipants`) a recebe, e
   * sem ela um agente recém-salvo apareceria no editor e não na lista.
   */
  revisao: number;
  /** Alguma escrita em curso — trava os botões que não podem repetir. */
  salvando: boolean;

  criarAgente: (corpo: AgentCorpoV3) => Promise<unknown>;
  salvarAgente: (slug: string, corpo: AgentCorpoV3) => Promise<unknown>;
  restaurarAgente: (slug: string) => Promise<unknown>;

  /** Arquiva. Devolve os BLOQUEADORES quando o servidor recusa por uso — ver o comentário
      de `arquivar` sobre por que esta não passa por `useMutation`. **`[]` = arquivou.** */
  apagarAgente: (slug: string) => Promise<Bloqueador[]>;

  /** Busca a ficha completa de um agente. `null` = não deu. */
  carregarFicha: (slug: string) => Promise<AgenteComCru | null>;
  /** A ficha já carregada, se houver. Traz o `_cru` que o `PUT` precisa (F-2). */
  fichaDe: (slug: string) => AgenteComCru | null;
}

/** @param ativo `false` não lê: o compor só liga o acervo na aba que o mostra (`recursos-da-aba.ts`). */
export function useStudioAgents(ativo = true): AcervoDeAgentes {
  const { accessToken } = useAuth();
  const { state, dispatch } = useStudioStore();
  /* A chave de invalidação do `useFetch`: toda escrita bem-sucedida a incrementa, e o
     acervo volta do servidor. Recarregar em vez de remendar o store é o que mantém a tela
     igual ao banco — o servidor versiona, arquiva em cascata e decide entre `nova_versao`
     e `publicar_rascunho`, e espelhar essas regras no cliente seria escrevê-las duas
     vezes. */
  const [chave, setChave] = useState(0);
  const recarregar = useCallback(() => setChave((n) => n + 1), []);

  /**
   * As fichas abertas, fora do store e de propósito.
   *
   * Elas carregam o `_cru` — a resposta do servidor byte a byte, que é o que a F-2 exige
   * para gravar sem zerar campo não modelado. O store guarda o MODELO DA TELA, não o do
   * fio, e enfiar o cru nele daria duas fontes para o mesmo agente.
   *
   * É também o que mantém `agents/loaded` sendo substituição pura: se a ficha morasse no
   * store, cada recarga teria de preservá-la seletivamente, como `dossiers/loaded` faz com
   * o corpo das fatias. Quem junta as duas é o despacho abaixo, a cada recarga: o agente
   * cuja ficha já chegou vai ao store completo (repertório incluído), sem o `_cru`.
   */
  const [fichas, setFichas] = useState<Record<string, AgenteComCru>>({});

  const { data, loading, error } = useFetch<StudioAgent[], AgentResumoV3[]>(
    ativo ? ACERVO : null,
    paraOStore,
    chave,
  );

  /* O despacho vive num efeito, e não dentro da `mapperFn` do `useFetch`: a mapperFn roda
     no `.then` da resposta, e despachar de lá seria efeito escondido num tradutor de
     tipos — quem lesse `paraOStore` não veria o store mudar.

     O agente de quem a ficha já chegou entra no store COMPLETO, com o repertório: o
     resumo da lista não traz métodos nem dossiês, e é do store que o painel os lê
     (`agent-repertoire.ts`). Sem esta troca a ficha só servia ao Salvar, e a aba
     Agentes mostrava todo agente sem método e sem dossiê (23/10). O `_cru` fica de fora:
     o store guarda o modelo da tela, não o do fio. */
  useEffect(() => {
    if (!data) return;
    const agents = data.map((a) => {
      const ficha = fichas[a.slug];
      if (!ficha) return a;
      const { _cru: _, ...completo } = ficha;
      return completo;
    });
    dispatch({ type: "agents/loaded", agents });
  }, [data, fichas, dispatch]);

  const token = accessToken;

  const criar = useMutation({
    mutationFn: (corpo: AgentCorpoV3) => api.criarAgente(corpo, token),
    successMessage: "Agente criado",
    errorMessage: api.erroDoAgente,
    onSuccess: recarregar,
  });

  const salvar = useMutation({
    mutationFn: (slug: string, corpo: AgentCorpoV3) => api.salvarAgente(slug, corpo, token),
    /* `inalterado` é resposta legítima: o servidor compara o hash do conteúdo e não cria
       versão quando nada mudou. Dizer "salvo" ali seria mentir sobre o que aconteceu. */
    successMessage: (r: api.RespostaDaGravacao) =>
      r.acao === "inalterado" ? "Nada mudou no agente" : "Agente salvo",
    errorMessage: api.erroDoAgente,
    /* A ficha é relida junto: é ela que leva o repertório ao store, e a de antes do
       Salvar mostraria os métodos de antes. */
    onSuccess: (_r, slug) => {
      recarregar();
      void carregarFicha(slug);
    },
  });

  const restaurar = useMutation({
    mutationFn: (slug: string) => api.restaurarAgente(slug, token),
    successMessage: "Agente restaurado",
    errorMessage: api.erroDoAgente,
    onSuccess: recarregar,
  });

  /**
   * Arquivar, à mão.
   *
   * ⚠ **Não passa por `useMutation` porque o `useMutation` sempre dá toast no erro**, e a
   * recusa que importa aqui — 409 com `referenciado_por` — precisa de um DIÁLOGO que
   * nomeie os squads, com a lista inteira e um "OK" que a pessoa lê. Os dois juntos diriam
   * a mesma coisa duas vezes, e o toast ainda ofereceria "Tentar de novo" para um gesto
   * que vai ser recusado de novo enquanto o vínculo existir.
   *
   * Devolve a lista de bloqueadores: vazia significa que arquivou. Os outros erros viram
   * toast aqui mesmo — eles não têm nada a nomear.
   */
  const apagarAgente = useCallback(
    async (slug: string): Promise<Bloqueador[]> => {
      try {
        await api.arquivarAgente(slug, token);
        recarregar();
        return [];
      } catch (e) {
        const bloqueadores = api.bloqueadoresDe(e);
        if (!bloqueadores.length) toast.error(api.erroDoAgente(e));
        return bloqueadores;
      }
    },
    [recarregar, token],
  );

  /* Leitura sob demanda, fora do `useFetch`: a URL muda a cada agente aberto, e o
     `useFetch` guarda UM recurso por chamada. Não recarrega a lista no sucesso — só a
     ficha chegou, e re-buscar o acervo inteiro para preencher uma persona desfaria o
     motivo de ela não vir no resumo. */
  const carregarFicha = useCallback(
    async (slug: string): Promise<AgenteComCru | null> => {
      try {
        const ficha = agenteDaFicha(await api.lerAgente(slug, token));
        setFichas((atuais) => ({ ...atuais, [slug]: ficha }));
        return ficha;
      } catch (e) {
        toast.error(api.erroDoAgente(e));
        return null;
      }
    },
    [token],
  );

  const fichaDe = useCallback((slug: string) => fichas[slug] ?? null, [fichas]);

  return {
    agents: state.agents.length ? state.agents : SEM_AGENTES,
    loading,
    error,
    recarregar,
    revisao: chave,
    salvando: criar.isPending || salvar.isPending || restaurar.isPending,
    criarAgente: criar.mutate,
    salvarAgente: salvar.mutate,
    restaurarAgente: restaurar.mutate,
    apagarAgente,
    carregarFicha,
    fichaDe,
  };
}
