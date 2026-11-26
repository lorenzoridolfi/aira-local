/**
 * Que leituras cada aba do Squad Studio precisa (27/10).
 *
 * O `ComposeView` serve todas as abas com um só corpo de hooks, e até aqui chamava os
 * acervos sem condição: abrir `/canvas/studio/squads` mandava agentes, métodos,
 * dossiês, participantes e grupos de persona que a lista de squads não lê. Agora cada
 * acervo só sai quando uma aba que o mostra é aberta.
 *
 * A liberação é PEGAJOSA: o recurso liberado não volta a ser desligado. O `useFetch`
 * limpa `data` e esquece a chave quando a URL vira `null`, então desligar ao sair da
 * aba faria a volta refazer a leitura e piscar vazia. Ela mora no studio store, e não
 * no componente, para sobreviver ao remount do compor quando um squad é aberto.
 */

import { useEffect } from "react";

import type { StudioTab } from "../studio-routes";
import { useStudioStore, type RecursoDoEstudio, type RecursosLiberados } from "./studio-store";

/* Quem lê o quê, aba a aba:
   - `agentes` (`state.agents`): a mesa e a validação do Workflows, o "usado por" de
     Dossiês e Métodos, a ficha do squad aberto e as vistas do cliente.
   - `metodos`: a estante, o seletor da ficha do agente, o quality gate do Workflows.
   - `dossies`: o explorer, a ficha do agente e o plano/validação do Workflows.
   - `participantes` e `gruposDePersona`: só a galeria da aba Agentes.
   - `squadsArquivados`: a estante de squads (ativos × Arquivados), o seletor de squad do
     Workflows e do Entregável, a visão do cliente e o redirect do squad arquivado aberto
     pela URL (que vale em qualquer aba com slug).
   - `agentesArquivados`: o filtro `agenteVisivel` e a sub-aba Arquivados de Agentes. */
const POR_ABA: Record<StudioTab, readonly RecursoDoEstudio[]> = {
  squads: ["squadsArquivados"],
  workflows: ["agentes", "metodos", "dossies", "agentesArquivados", "squadsArquivados"],
  agents: [
    "agentes",
    "metodos",
    "dossies",
    "participantes",
    "gruposDePersona",
    "agentesArquivados",
  ],
  dossiers: ["dossies", "agentes"],
  methods: ["metodos", "agentes"],
  deliverable: ["squadsArquivados"],
  client: ["agentes", "metodos", "squadsArquivados"],
};

/** Com squad aberto, toda aba resolve o elenco pelos agentes da loja e precisa saber se
    o squad da URL está arquivado. */
const COM_SQUAD: readonly RecursoDoEstudio[] = ["agentes", "squadsArquivados"];

/** Os recursos que a aba lê. */
export function recursosDaAba(tab: StudioTab, temSlug: boolean): readonly RecursoDoEstudio[] {
  const daAba = POR_ABA[tab];
  if (!temSlug) return daAba;
  return [...new Set([...daAba, ...COM_SQUAD])];
}

/** Libera os recursos da aba aberta e devolve tudo o que já foi liberado nesta montagem
    do studio store. Os da aba atual entram já no render em que ela abre, sem esperar o
    despacho do efeito: senão o primeiro render da aba diria "vazio" em vez de
    "carregando". */
export function useRecursosDaAba(tab: StudioTab, slug: string | undefined): RecursosLiberados {
  const { state, dispatch } = useStudioStore();
  const temSlug = Boolean(slug);
  const daAba = recursosDaAba(tab, temSlug);
  useEffect(() => {
    dispatch({ type: "recursos/liberar", recursos: recursosDaAba(tab, temSlug) });
  }, [tab, temSlug, dispatch]);
  const liberados = state.recursosLiberados;
  if (daAba.every((r) => liberados[r])) return liberados;
  const comAba = { ...liberados };
  for (const r of daAba) comAba[r] = true;
  return comAba;
}
