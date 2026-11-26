/**
 * As personas sintéticas do cliente selecionado, para a sub-aba Personas do Estúdio.
 *
 * Substitui `MOCK_PERSONA_GROUPS`/`MOCK_USERS`: os grupos vêm de `GET /personas/grupos` e
 * as pessoas de `GET /personas/grupos/{id}/personas`, as duas carimbadas com o
 * `x-customer-id` do cliente escolhido. A sub-aba é LEITURA — criar e editar persona é
 * outro produto, com tela própria em `/personas` (D-2).
 *
 * Nenhum adaptador de ficha: a rota devolve o `detalhe()` do serviço de personas
 * (`domain/persona_dados.py`, `perfil_detalhe`), que já é o `PersonaProfile` do front,
 * campo a campo. É por isso que as pessoas passam pelo `usePersonas` da jornada de
 * personas em vez de ganharem transporte próprio aqui.
 *
 * ⚠ **Uma chamada por grupo, sob demanda** (TD-4). Não existe rota em lote, e o gateway
 * corta em 100 requisições por minuto por IP: buscar as pessoas de todos os grupos na
 * montagem encostaria no limite num cliente com dezenas de grupos. Daí o cache por
 * `grupo.id` deste módulo — reabrir um grupo já visto não gasta chamada nenhuma.
 *
 * ⚠ **`customerHeaders` é AUSENTE quando não há cliente, nunca `{ 'x-customer-id': '' }`**:
 * a string vazia faz o backend entrar no ramo "customer selecionado" e resolver o cliente
 * DEFAULT, isto é, mostrar as personas de um cliente que ninguém pediu. Por isso o gate é
 * o `deferred` do `useTenantScope()`, e não um header vazio.
 *
 * Diverge de propósito do `use-studio-agents`, que NÃO manda escopo de cliente: o acervo
 * de agentes é compartilhado entre clientes, as personas não (R-9).
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { usePersonas } from "@/features/synthetic-users/hooks/use-personas";
import useFetch from "@/hooks/use-fetch";
import { useTenantScope } from "@/providers/TenantProvider";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";

export const GRUPOS_PATH = "/personas/grupos";

/* Vazio com identidade estável: um `?? []` inline criaria um array novo a cada render, e
   todo consumidor que o tivesse em deps re-executaria à toa. */
const SEM_GRUPOS: PersonaGroup[] = [];

/** As pessoas de cada grupo já buscado, por `grupo.id`. */
type CachePorGrupo = Record<string, PersonaProfile[]>;

export interface PersonasDoCliente {
  grupos: PersonaGroup[];
  /**
   * As pessoas do grupo, ou `undefined` quando ninguém as buscou ainda.
   *
   * O `undefined` é informação: separa "este grupo não tem ninguém" (`[]`) de "ainda não
   * chegou" — sem ele a sub-aba mostraria o estado vazio do produto durante a espera.
   */
  personasDoGrupo: (grupoId: string) => PersonaProfile[] | undefined;
  loading: boolean;
  error: string | null;
  /** `mjv-admin` sem cliente: nada é buscado e a tela pede a seleção (ASM-17). */
  deferred: boolean;
}

/**
 * @param grupoAtivoId grupo cujas pessoas interessam AGORA. `null`/`undefined` não busca
 * pessoa nenhuma — é o estado normal enquanto a pessoa ainda não escolheu um grupo.
 */
export function useStudioPersonas(grupoAtivoId?: string | null): PersonasDoCliente {
  const { deferred, customerHeaders, scopeKey } = useTenantScope();
  const [cache, setCache] = useState<CachePorGrupo>({});

  const grupos = useFetch<PersonaGroup[], PersonaGroup[]>(
    deferred ? null : GRUPOS_PATH,
    (res) => res,
    undefined,
    customerHeaders,
  );

  /* O cache é do cliente ANTERIOR quando o escopo muda — mantê-lo mostraria as pessoas de
     um cliente sob os grupos de outro. Zerar devolve os grupos abertos ao estado "ainda
     não chegou", e a busca acontece de novo. Os grupos não precisam disto: os headers
     entram na chave de dedup do `useFetch`, que já re-busca sozinho. */
  const escopoAnterior = useRef(scopeKey);
  useEffect(() => {
    if (escopoAnterior.current === scopeKey) return;
    escopoAnterior.current = scopeKey;
    setCache({});
  }, [scopeKey]);

  const jaNoCache = grupoAtivoId ? grupoAtivoId in cache : false;
  /* `enabled` exige o grupo: `usePersonas()` SEM grupo busca `GET /personas`, a lista
     inteira do cliente — o oposto do carregamento sob demanda. O gate do escopo
     (`deferred`) já está dentro do hook e se SOMA a este. */
  const { personas, loading, error } = usePersonas(grupoAtivoId ?? undefined, {
    enabled: Boolean(grupoAtivoId) && !jaNoCache,
  });

  /* Guardar no cache num efeito, e não na `mapperFn` do `useFetch`: a mapperFn é um
     tradutor de tipos, e escrever estado de lá seria efeito escondido. */
  useEffect(() => {
    if (!grupoAtivoId || !personas) return;
    setCache((atual) =>
      grupoAtivoId in atual ? atual : { ...atual, [grupoAtivoId]: personas },
    );
  }, [grupoAtivoId, personas]);

  const personasDoGrupo = useCallback(
    (grupoId: string): PersonaProfile[] | undefined => cache[grupoId],
    [cache],
  );

  return {
    grupos: grupos.data ?? SEM_GRUPOS,
    personasDoGrupo,
    loading: grupos.loading || loading,
    error: grupos.error ?? error,
    deferred,
  };
}
