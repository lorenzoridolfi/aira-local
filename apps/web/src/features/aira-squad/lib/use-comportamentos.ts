/**
 * O comportamento do agente em cada fase de um squad, para um cliente: a versão do
 * cliente das DUAS coisas que a fase configura por agente no Workflows, a tarefa e a
 * busca na web (spec `2026-10-19-contexto-do-cliente-design.md` §10.7, revisto na tarde
 * de 21/10). A tarefa do cliente substitui a do squad naquela fase; a busca dele
 * substitui a do squad. Copiado, não herdado: duplicar um squad leva o que estava
 * registrado no original.
 *
 * A rota é `routes/comportamentos.py`; com `VITE_USE_MOCKS` a tela fala com
 * `comportamentos-mock.ts`, que tem o mesmo contrato.
 */

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import useFetch from "@/hooks/use-fetch";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import type { BuscaDoAgente } from "../studio/lib/studio-types";

/** O que o cliente mudou numa célula. `tarefa` vazia = a do squad; `busca` null = a do
    squad (uma busca sem fonte nenhuma é "não busca", e não é null). */
export interface CelulaDoCliente {
  tarefa: string;
  busca: BuscaDoAgente | null;
}

export interface Comportamento extends CelulaDoCliente {
  faseId: string;
  /** O slug do agente. */
  agente: string;
  atualizadoEm: string;
}

/** O que um Salvar muda: só a tarefa, só a busca, ou as duas. O campo ausente fica. */
export type MudancaDaCelula = Partial<CelulaDoCliente>;

export interface Comportamentos {
  loading: boolean;
  /** O registrado para o agente na fase; a célula vazia quando não há. */
  de: (faseId: string, agente: string) => CelulaDoCliente;
  /** Grava o que mudou; a célula que fica sem tarefa e sem busca se apaga. */
  gravar: (faseId: string, agente: string, mudanca: MudancaDaCelula) => Promise<boolean>;
}

export const CELULA_VAZIA: CelulaDoCliente = { tarefa: "", busca: null };

const enc = encodeURIComponent;
const baseDoSquad = (tenantId: string, squadSlug: string) =>
  `/squad/clients/${enc(tenantId)}/squads/${enc(squadSlug)}/comportamentos`;
const daResposta = (res: { comportamentos?: Comportamento[] } | undefined) => res?.comportamentos ?? [];

/** Sem cliente ou sem squad não busca nada. */
export function useComportamentos(tenantId: string | null, squadSlug: string | null): Comportamentos {
  const { accessToken } = useAuth();
  const [nonce, setNonce] = useState(0);
  const base = tenantId && squadSlug ? baseDoSquad(tenantId, squadSlug) : null;
  const res = useFetch<Comportamento[], { comportamentos?: Comportamento[] }>(base, daResposta, nonce);
  const porCelula = useMemo(
    () =>
      new Map<string, CelulaDoCliente>(
        (res.data ?? []).map((c) => [`${c.faseId}|${c.agente}`, { tarefa: c.tarefa ?? "", busca: c.busca ?? null }]),
      ),
    [res.data],
  );

  const gravar = useCallback(
    async (faseId: string, agente: string, mudanca: MudancaDaCelula) => {
      if (!base) return false;
      try {
        await apiFetch(`${base}/${enc(faseId)}/${enc(agente)}`, {
          method: "PUT",
          body: JSON.stringify(mudanca),
          token: accessToken,
        });
        setNonce((n) => n + 1);
        return true;
      } catch (err) {
        toast.error("Não foi possível salvar. Tente novamente.", {
          description: err instanceof Error ? err.message : undefined,
        });
        return false;
      }
    },
    [base, accessToken],
  );

  return useMemo(
    () => ({
      loading: res.loading,
      de: (faseId, agente) => porCelula.get(`${faseId}|${agente}`) ?? CELULA_VAZIA,
      gravar,
    }),
    [res.loading, porCelula, gravar],
  );
}

/** Copia para o squad novo o que cada cliente tinha registrado no original. Quem chama
    não espera: a cópia do squad já foi feita, e a falha só avisa. */
export function useCopiarComportamentos(): (deSquad: string, paraSquad: string) => void {
  const { accessToken } = useAuth();
  return useCallback(
    (deSquad, paraSquad) => {
      apiFetch("/squad/comportamentos/copiar", {
        method: "POST",
        body: JSON.stringify({ deSquad, paraSquad }),
        token: accessToken,
      }).catch(() =>
        toast.error("Não foi possível copiar os comportamentos.", {
          description: "A cópia nasceu sem as tarefas e as buscas dos clientes.",
        }),
      );
    },
    [accessToken],
  );
}
