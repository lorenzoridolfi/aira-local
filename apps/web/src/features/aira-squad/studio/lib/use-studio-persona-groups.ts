/**
 * Os grupos de persona da barra da sub-aba Personas, por `GET /squad/v1/participants/groups`.
 *
 * Saem do ESCOPO, não das pessoas carregadas: a lista de participantes é paginada, e derivar
 * a barra das 30 primeiras esconderia os grupos que só aparecem na página 5. O escopo é o
 * mesmo da lista (`customerHeaders` ausente sem cliente = todos os tenants, para o
 * mjv-admin); como os headers entram na chave do `useFetch`, trocar de cliente re-busca.
 */

import useFetch from "@/hooks/use-fetch";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { useEscopoDoCliente } from "./escopo-do-cliente";

import { GRUPOS_DE_PARTICIPANTES, type RespostaDosGruposV3 } from "./participants-api";

const SEM_GRUPOS: PersonaGroup[] = [];

/** `count` vira `sample_count`, a contagem que o `PersonaGroup` já sabe exibir. */
function paraGrupos(res: RespostaDosGruposV3): PersonaGroup[] {
  return (res?.items ?? []).map((g) => ({
    id: g.id,
    label: g.label,
    description: g.description ?? "",
    sample_count: g.count,
  }));
}

export interface GruposDePersonaDoEstudio {
  grupos: PersonaGroup[];
  loading: boolean;
  error: string | null;
}

/** @param cliente o do seletor do Studio (`null` = Visão geral); ausente = o da plataforma.
    @param ativo `false` não lê: o compor só liga a barra de grupos na aba Agentes. */
export function useStudioPersonaGroups(
  cliente?: string | null,
  ativo = true,
): GruposDePersonaDoEstudio {
  const { customerHeaders } = useEscopoDoCliente(cliente);
  const { data, loading, error } = useFetch<PersonaGroup[], RespostaDosGruposV3>(
    ativo ? GRUPOS_DE_PARTICIPANTES : null,
    paraGrupos,
    undefined,
    customerHeaders,
  );
  return { grupos: data ?? SEM_GRUPOS, loading, error };
}
