import { useCallback, useState } from 'react';
import useFetch from '@/hooks/use-fetch';
import { useTenantScope } from '@/providers/TenantProvider';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { PersonaProfile } from '@/features/users/types';
import type { PreviewPersona } from '../services/personas-api';

const BASE = '';

interface UsePersonasOptions {
  /**
   * Gate de fetch. `false` → não dispara nenhuma requisição (estado vazio).
   * Permite a um consumidor buscar personas só sob demanda (ex.: ao abrir um
   * modal para um grupo específico), evitando o `GET /personas` (lista
   * completa) disparado incondicionalmente em toda montagem do componente.
   */
  enabled?: boolean;
}

/** As pessoas de um grupo, filtradas no servidor por `grupo_id`. */
export function personasDoGrupoPath(grupoId: string): string {
  return `${BASE}/personas/grupos/${grupoId}/personas`;
}

/** API retorna "grupo" (legado) e "clusterId" (novo). Garante que clusterId está
    preenchido para compatibilidade de leitura nos consumidores. */
export function comClusterId(res: PersonaProfile[]): PersonaProfile[] {
  return res.map((p) => ({
    ...p,
    clusterId: p.clusterId ?? (p as unknown as Record<string, string>).grupo,
  }));
}

export function usePersonas(grupoId?: string, { enabled = true }: UsePersonasOptions = {}) {
  // Escopo do cliente selecionado. `deferred` é um gate que se SOMA ao `enabled`
  // do chamador: um `mjv-admin` sem cliente não tem balde nenhum a listar, e o
  // `GET /personas` sem `x-customer-id` devolveria a lista completa.
  const { deferred, customerHeaders } = useTenantScope();
  const [invalidateKey, setInvalidateKey] = useState(0);
  // Com grupo: filtra no SERVIDOR por grupo_id (uuid) via endpoint dedicado. O
  // GET /personas não expõe grupo_id — só `grupo`/`clusterId` (= NOME do grupo),
  // então um filtro client-side por id (group.id = uuid) nunca casava e a aba
  // caía vazia. Sem grupo: lista todas. Como a URL entra nas deps do useFetch,
  // a transição fallback → grupo real refaz o fetch automaticamente.
  const urlDoEscopo = grupoId ? personasDoGrupoPath(grupoId) : `${BASE}/personas`;
  const url = enabled && !deferred ? urlDoEscopo : null;
  const { data, loading, error } = useFetch<PersonaProfile[], PersonaProfile[]>(
    url,
    comClusterId,
    invalidateKey,
    customerHeaders,
  );
  const refetch = useCallback(() => setInvalidateKey((k) => k + 1), []);
  return { personas: data, loading, error, refetch };
}

export function usePersonaDetalhe(id: string | null | undefined): MockResourceState<PersonaProfile> {
  const { deferred, customerHeaders } = useTenantScope();
  const path = id && !deferred ? `${BASE}/personas/${id}` : null;
  return useFetch<PersonaProfile, PersonaProfile>(path, (res) => res, undefined, customerHeaders);
}

export function usePersonaPreview() {
  const { deferred, customerHeaders } = useTenantScope();
  const [invalidateKey, setInvalidateKey] = useState(0);
  const { data, loading, error } = useFetch<PreviewPersona[], PreviewPersona[]>(
    deferred ? null : `${BASE}/personas/preview`,
    (res) => res,
    invalidateKey,
    customerHeaders,
  );
  const refetch = useCallback(() => setInvalidateKey((k) => k + 1), []);
  return { previews: data, loading, error, refetch };
}
