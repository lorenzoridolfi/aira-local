/**
 * As sessões do cliente para quem só precisa LER a fila (a home, antes de enviar, e a sala,
 * na fila, no gate e na pausa). É a mesma rota da biblioteca (`GET /squad/v1/session`): a
 * fila sai do `status` e do `queue_position` que ela já devolve.
 *
 * Leitura leve: uma busca ao ligar e outra a cada `intervalMs`, só enquanto `ativo` e com a
 * aba do navegador visível. Falha de rede não vira erro na tela: fica o que já foi lido, e a
 * tela segue com o texto sem nome e sem prazo.
 */

import { useEffect, useState } from "react";
import { CREW_ENGINE_ENABLED } from "@/lib/env";
import { useAuth } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import { listSquadSessions, type SquadSessionSummary } from "./squad-engine";

export interface SessoesDoCliente {
  sessoes: SquadSessionSummary[];
  /** A primeira leitura já voltou (com a lista ou com falha): a tela já pode dizer o que
      sabe, em vez de esperar por um nome que talvez não venha. */
  pronta: boolean;
}

const SEM_LEITURA: SessoesDoCliente = { sessoes: [], pronta: false };
const INTERVALO_MS = 10_000;

export function useSessoesDoCliente({
  ativo,
  intervalMs = INTERVALO_MS,
}: {
  ativo: boolean;
  intervalMs?: number;
}): SessoesDoCliente {
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  // Sem cliente escolhido não há de qual fila ler (o motor resolveria um cliente arbitrário).
  const { deferred } = useTenantScope();
  const [estado, setEstado] = useState<SessoesDoCliente>(SEM_LEITURA);
  const ligado = ativo && CREW_ENGINE_ENABLED && !deferred && !!accessToken;

  useEffect(() => {
    if (!ligado) {
      setEstado(SEM_LEITURA);
      return;
    }
    let vivo = true;
    const ler = async () => {
      try {
        const lista = await listSquadSessions(accessToken, currentTenantId);
        if (vivo) setEstado({ sessoes: Array.isArray(lista) ? lista : [], pronta: true });
      } catch {
        if (vivo) setEstado((antes) => (antes.pronta ? antes : { ...antes, pronta: true }));
      }
    };
    void ler();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void ler();
    }, intervalMs);
    return () => {
      vivo = false;
      clearInterval(timer);
    };
  }, [ligado, accessToken, currentTenantId, intervalMs]);

  return estado;
}
