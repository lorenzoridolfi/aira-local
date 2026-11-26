/**
 * A lista de participantes do Estúdio: agentes e personas por `GET /squad/v1/participants`,
 * PAGINADA de 30 em 30 (`.specs/features/api-ai-squad-v4-participants/pagination.md`).
 *
 * O recorte é do servidor: a sub-aba vira `agent_class`/`kind`, o grupo de persona vira
 * `group_id` e a busca vira `q` (ver `consultaDaAba`). A 1ª página sai ao montar e a cada
 * mudança de aba, busca (com debounce de `BUSCA_DEBOUNCE_MS`), grupo, cliente ou `revisao`;
 * `loadMore()` pede o `next_cursor` e ACUMULA. Toda resposta carrega um número de pedido e
 * é descartada se outro pedido saiu depois (modelo: `use-internal-audit.ts`), então uma
 * página velha nunca pousa sobre a lista de outro filtro.
 *
 * ⚠ **`deferred` NÃO trava a busca aqui, ao contrário de `use-studio-personas.ts`.** Lá,
 * `deferred` (mjv-admin sem cliente escolhido) significa "não há o que mostrar, peça um
 * cliente". Aqui é o caso "tudo" da regra de escopo (D-3 em
 * `.specs/features/squad-studio-participants/context.md`): sem `x-customer-id`, o mjv-admin
 * recebe os agentes e as personas de TODOS os tenants. Travar em `deferred` esconderia
 * exatamente o que esse caso existe para mostrar.
 *
 * O header: `customerHeaders` é AUSENTE sem cliente, nunca `{ "x-customer-id": "" }`. A
 * string vazia não pede "tudo"; ela faz o backend resolver um cliente que ninguém pediu. O
 * `useTenantScope()` já entrega assim.
 *
 * Trocar de filtro ou de cliente ESVAZIA a lista na hora: mostrar a página de outro cliente
 * enquanto a nova chega é exatamente o "dado do cliente errado". Só a `revisao` (a chave que
 * `useStudioAgents` incrementa a cada escrita, F5 do design) recarrega SEM esvaziar, e pede
 * de uma vez quantos já estavam carregados (até 100): a ficha aberta é procurada nesta lista,
 * e voltar à 1ª página a fecharia se o agente salvo estivesse na terceira.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { apiFetch } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { useEscopoDoCliente } from "./escopo-do-cliente";

import type { AgentsTab } from "../../types";
import {
  PAGINA_DE_PARTICIPANTES,
  urlDosParticipantes,
  type ConsultaDosParticipantes,
  type ParticipanteAgenteV3,
  type ParticipantePersonaV3,
  type ParticipanteV3,
  type RespostaDosParticipantesV3,
} from "./participants-api";

/** A espera entre a última tecla da busca e o pedido. */
export const BUSCA_DEBOUNCE_MS = 300;

/** O teto de `limit` da rota: a recarga por `revisao` não pede mais que isto de uma vez. */
const LIMITE_MAXIMO = 100;

/* Vazios com identidade estável: um `?? []` inline criaria um array novo a cada render, e
   todo consumidor que o tivesse em deps re-executaria à toa. */
const SEM_ITENS: ParticipanteV3[] = [];

/**
 * Sub-aba → query. Todos não recorta; Especialistas e Stakeholders são `agent_class`;
 * Personas é `kind=persona`, com `group_id` só quando um grupo foi escolhido (`null` = o
 * "Todos" da barra de grupos). Nas outras abas o grupo é ignorado: junto com `agent_class`
 * ele seria 422.
 */
export function consultaDaAba(
  tab: AgentsTab,
  q: string,
  groupId: string | null,
): ConsultaDosParticipantes {
  const busca = q.trim() ? { q: q.trim() } : {};
  if (tab === "agent-expert") return { agent_class: "expert", ...busca };
  if (tab === "agent-stakeholder") return { agent_class: "stakeholder", ...busca };
  if (tab === "agent-persona") {
    return { kind: "persona", ...(groupId ? { group_id: groupId } : {}), ...busca };
  }
  return busca;
}

/** O valor `atrasoMs` depois da última mudança. Começa igual ao inicial, sem esperar. */
function useValorAtrasado<T>(valor: T, atrasoMs: number): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const id = setTimeout(() => setAtrasado(valor), atrasoMs);
    return () => clearTimeout(id);
  }, [valor, atrasoMs]);
  return atrasado;
}

export interface FiltroDosParticipantes {
  tab: AgentsTab;
  /** O texto cru da caixa de busca; o hook espera `BUSCA_DEBOUNCE_MS` antes de pedir. */
  q: string;
  /** O grupo escolhido na barra da sub-aba Personas; `null` = todos. */
  groupId: string | null;
  /** Muda a cada escrita no acervo de agentes; mudar recarrega a lista. */
  revisao: number;
  /** O cliente do seletor do Studio (`null` = Visão geral). Ausente = o da plataforma. */
  cliente?: string | null;
  /** `false` não lê: o compor só liga a galeria na aba Agentes. Ausente = lê. */
  ativo?: boolean;
}

export interface ParticipantesDoEstudio {
  agentes: ParticipanteAgenteV3[];
  personas: ParticipantePersonaV3[];
  /** Só a 1ª página (ou a recarga por `revisao`). */
  loading: boolean;
  /** Uma página seguinte a caminho. */
  loadingMore: boolean;
  /** Há `next_cursor`: `loadMore()` traz mais. */
  hasMore: boolean;
  /** A falha da 1ª página. */
  error: string | null;
  /** A falha de uma página seguinte. Fica separada de `error` porque o que já carregou
      continua valendo; e enquanto ela existir a rolagem não tenta sozinha de novo (um
      `loadMore()` explícito tenta). */
  loadMoreError: string | null;
  /** Pede a próxima página e a acrescenta. Sem efeito se não houver mais, ou se já houver
      um pedido em curso. */
  loadMore: () => void;
}

const mensagemDe = (err: unknown) => (err instanceof Error ? err.message : "Erro desconhecido");

export function useStudioParticipants({
  tab,
  q,
  groupId,
  revisao,
  cliente,
  ativo = true,
}: FiltroDosParticipantes): ParticipantesDoEstudio {
  const { accessToken } = useAuth();
  const { customerHeaders } = useEscopoDoCliente(cliente);
  const busca = useValorAtrasado(q.trim(), BUSCA_DEBOUNCE_MS);

  /* Forma ESTÁVEL dos headers (como no `useFetch`): o objeto do escopo pode ser novo a cada
     render, e nas deps dispararia o pedido sem parar. */
  const headersKey = customerHeaders ? JSON.stringify(Object.entries(customerHeaders).sort()) : "";
  const headers = useMemo<Record<string, string> | undefined>(
    () => (headersKey ? Object.fromEntries(JSON.parse(headersKey)) : undefined),
    [headersKey],
  );
  const consulta = useMemo(() => consultaDaAba(tab, busca, groupId), [tab, busca, groupId]);
  /* Tudo o que define QUAL lista é esta. A `revisao` fica de fora de propósito: ela não
     muda a lista, só pede que seja relida. */
  const chave = `${accessToken ?? ""}::${headersKey}::${JSON.stringify(consulta)}`;

  const [items, setItems] = useState<ParticipanteV3[]>(SEM_ITENS);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const reqIdRef = useRef(0);
  /* Guarda síncrona contra o segundo `loadMore` antes do re-render (o observer pode chamar
     duas vezes seguidas). */
  const ocupadoRef = useRef(false);
  const carregadosRef = useRef(0);
  const chaveRef = useRef<string | null>(null);
  const pedidoRef = useRef<string | null>(null);

  useEffect(() => {
    if (!accessToken || !ativo) return;
    /* Dedup do mesmo pedido (o duplo efeito do StrictMode), como no `useFetch`. */
    const pedido = `${chave}::${revisao}`;
    if (pedidoRef.current === pedido) return;
    pedidoRef.current = pedido;

    const soRecarga = chaveRef.current === chave;
    chaveRef.current = chave;
    const reqId = ++reqIdRef.current;
    ocupadoRef.current = true;
    if (!soRecarga) {
      carregadosRef.current = 0;
      setItems(SEM_ITENS);
      setNextCursor(null);
    }
    const limit = soRecarga
      ? Math.min(LIMITE_MAXIMO, Math.max(PAGINA_DE_PARTICIPANTES, carregadosRef.current))
      : PAGINA_DE_PARTICIPANTES;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setLoadMoreError(null);

    apiFetch<RespostaDosParticipantesV3>(urlDosParticipantes({ ...consulta, limit }), {
      token: accessToken,
      headers,
    })
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        const pagina = res?.items ?? SEM_ITENS;
        carregadosRef.current = pagina.length;
        setItems(pagina);
        setNextCursor(res?.next_cursor ?? null);
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        carregadosRef.current = 0;
        setItems(SEM_ITENS);
        setNextCursor(null);
        setError(mensagemDe(err));
      })
      .finally(() => {
        if (reqId !== reqIdRef.current) return;
        ocupadoRef.current = false;
        setLoading(false);
      });
  }, [accessToken, ativo, chave, consulta, headers, revisao]);

  const loadMore = useCallback(() => {
    if (!accessToken || !nextCursor || ocupadoRef.current) return;
    const reqId = ++reqIdRef.current;
    ocupadoRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);

    apiFetch<RespostaDosParticipantesV3>(
      urlDosParticipantes({ ...consulta, limit: PAGINA_DE_PARTICIPANTES, cursor: nextCursor }),
      { token: accessToken, headers },
    )
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        const pagina = res?.items ?? SEM_ITENS;
        setItems((anteriores) => {
          const juntos = [...anteriores, ...pagina];
          carregadosRef.current = juntos.length;
          return juntos;
        });
        setNextCursor(res?.next_cursor ?? null);
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        setLoadMoreError(mensagemDe(err));
      })
      .finally(() => {
        if (reqId !== reqIdRef.current) return;
        ocupadoRef.current = false;
        setLoadingMore(false);
      });
  }, [accessToken, consulta, headers, nextCursor]);

  /* Uma passada, na ordem do servidor (alfabética, agentes e personas intercalados). A
     separação é por tipo; quem volta a intercalá-los para a tela é `participantesDaAba`. */
  const { agentes, personas } = useMemo(() => {
    const ags: ParticipanteAgenteV3[] = [];
    const pes: ParticipantePersonaV3[] = [];
    for (const item of items) {
      if (item.kind === "agent") ags.push(item);
      else if (item.kind === "persona") pes.push(item);
    }
    return { agentes: ags, personas: pes };
  }, [items]);

  return {
    agentes,
    personas,
    loading,
    loadingMore,
    hasMore: nextCursor !== null,
    error,
    loadMoreError,
    loadMore,
  };
}
