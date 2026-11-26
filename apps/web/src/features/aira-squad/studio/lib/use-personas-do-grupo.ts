/**
 * O perfil COMPLETO de uma persona, sob demanda, para a pré-visualização do Estúdio.
 *
 * A lista de participantes (`use-studio-participants`) traz só a demografia do card. O
 * `PersonaProfile` inteiro (narrativa, personalidade, axiomas…) sai de
 * `GET /personas/grupos/{id}/personas`, a mesma rota do `usePersonas`, quando alguém abre uma
 * persona daquele grupo. `/personas/{id}` não serve: ela filtra por `user_id` de quem gerou
 * (DV-1 do design).
 *
 * ⚠ **`deferred` NÃO trava a busca**, ao contrário do `usePersonas`. No escopo "tudo" (mjv-admin
 * sem cliente, D-3) a lista mostra personas de todos os tenants, e quem as vê tem de conseguir
 * abri-las. A rota do personas não filtra por tenant nesta leitura (pendência de lá, fora
 * desta spec), então sem `x-customer-id` ela responde do mesmo jeito. O header continua
 * AUSENTE sem cliente, nunca vazio: é o que o `useTenantScope()` entrega.
 *
 * ⚠ **Uma chamada por grupo** (TD-4 de `use-studio-personas.ts`): não há rota em lote, e o
 * gateway corta em 100 requisições por minuto por IP. Reabrir um grupo já visto não gasta
 * chamada. O cache cai quando o cliente muda: guardar perfis de um escopo sob outro mostraria
 * o que ninguém pediu.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { comClusterId, personasDoGrupoPath } from "@/features/synthetic-users/hooks/use-personas";
import type { PersonaProfile } from "@/features/users/types";
import useFetch from "@/hooks/use-fetch";
import { useEscopoDoCliente } from "./escopo-do-cliente";

/** Os perfis de cada grupo já buscado, por `grupo.id`. */
type CachePorGrupo = Record<string, PersonaProfile[]>;

/** A resposta carimbada com o grupo e o escopo que a pediram. É o carimbo que impede guardar
    a resposta de um grupo sob outro, quando o grupo ativo muda antes de ela chegar. */
interface RespostaDoGrupo {
  grupoId: string;
  escopo: string;
  perfis: PersonaProfile[];
}

export interface PersonasDoGrupo {
  /** O perfil completo, ou `undefined` enquanto o grupo não chegou (ou se a persona não está
      nele). Quem desenha usa o perfil parcial da lista até lá. */
  perfil: (personaId: string) => PersonaProfile | undefined;
  loading: boolean;
  error: string | null;
}

/** @param grupoId o grupo da persona aberta. `null` não busca nada.
    @param cliente o do seletor do Studio (`null` = Visão geral); ausente = o da plataforma. */
export function usePersonasDoGrupo(grupoId: string | null, cliente?: string | null): PersonasDoGrupo {
  const { customerHeaders, scopeKey } = useEscopoDoCliente(cliente);
  const [cache, setCache] = useState<CachePorGrupo>({});

  /* Zera antes de qualquer coisa ao trocar de cliente. Molde: `use-studio-personas.ts`. */
  const escopoAnterior = useRef(scopeKey);
  useEffect(() => {
    if (escopoAnterior.current === scopeKey) return;
    escopoAnterior.current = scopeKey;
    setCache({});
  }, [scopeKey]);

  const precisaBuscar = Boolean(grupoId) && !(grupoId! in cache);
  const { data, loading, error } = useFetch<RespostaDoGrupo, PersonaProfile[]>(
    precisaBuscar ? personasDoGrupoPath(grupoId!) : null,
    (res) => ({ grupoId: grupoId!, escopo: scopeKey, perfis: comClusterId(res ?? []) }),
    undefined,
    customerHeaders,
  );

  /* Guardar num efeito, e não na `mapperFn`: a mapperFn é um tradutor de tipos, e escrever
     estado de lá seria efeito escondido. */
  useEffect(() => {
    if (!data || data.escopo !== escopoAnterior.current) return;
    setCache((atual) =>
      data.grupoId in atual ? atual : { ...atual, [data.grupoId]: data.perfis },
    );
  }, [data]);

  const perfil = useCallback(
    (personaId: string): PersonaProfile | undefined =>
      grupoId ? cache[grupoId]?.find((p) => p.id === personaId) : undefined,
    [cache, grupoId],
  );

  return { perfil, loading: precisaBuscar && loading, error: precisaBuscar ? error : null };
}
