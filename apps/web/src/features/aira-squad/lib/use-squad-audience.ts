/**
 * A audiência dos squads no front: o mapa `slug → {tenantIds, allClients}` que a API
 * dá à MJV (`GET /squad/catalog/audience`) e o `PUT` que o mjv-admin usa para gravar.
 *
 * Vive por fora das três fontes de squad (vitrine, JSON, loja): nenhuma delas muda, e
 * cada tela junta pelo slug do motor (`engineSlugOfSquad`). Nada entra na loja do
 * estúdio, porque audiência é estado do banco, não rascunho de autoria. Spec
 * `2026-09-21-audiencia-do-squad-design.md` §5.1.
 *
 * No api-ai-squad (v4) a audiência mora na N:N `ai_crew.squad_tenant` + `squad.all_clients`
 * (`.specs/features/api-ai-squad-v4-squad-audience`, AUD-05..07, AUD-13).
 */

import { useCallback, useContext, useMemo, useState } from "react";
import { toast } from "sonner";
import useFetch from "@/hooks/use-fetch";
import { apiFetch } from "@/lib/api";
import type { Audience } from "@/lib/audience";
import { useAuth, useIsMJV } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import type { SquadAudienceContext } from "./filter-squads";
import { SquadCatalogContext } from "./squad-catalog-context";

export type AudienceMap = Record<string, Audience>;

export interface SquadAudience {
  /** `undefined` = sem linha = Interno. */
  audienceOf: (slug: string) => Audience | undefined;
  /** Devolve se gravou; a falha já virou toast aqui dentro. */
  setAudience: (slug: string, audience: Audience) => Promise<boolean>;
  /** O toggle "Considerar personalização do cliente" (spec 2026-09-22 §2.1). Rota
      própria: o `PUT` da audiência regrava a linha inteira e não leva o toggle. */
  setPersonalizar: (slug: string, ligado: boolean) => Promise<void>;
  loading: boolean;
}

const AUDIENCE_PATH = "/squad/catalog/audience";
const NO_MAP: AudienceMap = {};
const asMap = (res: AudienceMap) => res;

/** O valor fora do provider, e o do cliente: sem mapa, sem escrita. */
export const NO_AUDIENCE: SquadAudience = {
  audienceOf: () => undefined,
  setAudience: async () => false,
  setPersonalizar: async () => {},
  loading: false,
};

/**
 * O estado que o `SquadCatalogProvider` monta. Só a MJV busca (`url = null` para os
 * demais): o cliente recebe a vitrine já recortada pela API e não tem o que editar.
 * O erro do `PUT` sai em toast, como o `updateAudience` dos Espaços; a leitura
 * refaz pelo `nonce`.
 */
export function useSquadAudienceState(): SquadAudience {
  const isMjv = useIsMJV();
  const { accessToken } = useAuth();
  const [nonce, setNonce] = useState(0);
  const res = useFetch<AudienceMap, AudienceMap>(isMjv ? AUDIENCE_PATH : null, asMap, nonce);
  const map = res.data ?? NO_MAP;

  const setAudience = useCallback(
    async (slug: string, audience: Audience) => {
      try {
        await apiFetch(`/squad/catalog/squads/${encodeURIComponent(slug)}/audience`, {
          method: "PUT",
          body: JSON.stringify(audience),
          token: accessToken,
        });
        setNonce((n) => n + 1);
        return true;
      } catch (err) {
        toast.error("Não foi possível atualizar a associação", {
          description: err instanceof Error ? err.message : undefined,
        });
        return false;
      }
    },
    [accessToken],
  );

  const setPersonalizar = useCallback(
    async (slug: string, ligado: boolean) => {
      try {
        await apiFetch(`/squad/catalog/squads/${encodeURIComponent(slug)}/personalizar`, {
          method: "PUT",
          body: JSON.stringify({ ligado }),
          token: accessToken,
        });
        setNonce((n) => n + 1);
      } catch (err) {
        toast.error("Não foi possível mudar a personalização. Tente novamente.", {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [accessToken],
  );

  return useMemo(
    () => ({
      audienceOf: (slug: string) => map[slug],
      setAudience,
      setPersonalizar,
      loading: res.loading,
    }),
    [map, setAudience, setPersonalizar, res.loading],
  );
}

/** Tolerante à ausência do provider, como `useCatalogExpertsOptional`. */
export function useSquadAudience(): SquadAudience {
  return useContext(SquadCatalogContext)?.audience ?? NO_AUDIENCE;
}

/** Contexto de audiência (perfil MJV, cliente e mapa), memoizado para entrar em deps. */
export function useSquadAudienceContext(): SquadAudienceContext {
  const isMjv = useIsMJV();
  const { currentTenantId } = useTenant();
  const { audienceOf } = useSquadAudience();
  return useMemo(
    () => ({ isMjv, currentTenantId, audienceOf }),
    [isMjv, currentTenantId, audienceOf],
  );
}
