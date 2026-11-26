import { useMemo } from "react";
import { useTenantScope } from "@/providers/TenantProvider";

/** O pedaço do `TenantScope` que as buscas do Studio usam. */
export interface EscopoDoCliente {
  customerHeaders: Record<string, string> | undefined;
  scopeKey: string;
}

/**
 * O escopo das buscas do Studio. `cliente` ausente = o cliente da plataforma
 * (`useTenantScope`); presente = o do seletor do Studio (usuário, 15/10), que não
 * troca o cliente da sidebar. `null` é "Visão geral": sem `x-customer-id` — nunca
 * `""`, que faz o backend resolver um cliente que ninguém pediu.
 */
export function useEscopoDoCliente(cliente?: string | null): EscopoDoCliente {
  const daPlataforma = useTenantScope();
  return useMemo(() => {
    if (cliente === undefined) return daPlataforma;
    return {
      customerHeaders: cliente ? { "x-customer-id": cliente } : undefined,
      scopeKey: cliente ?? "",
    };
  }, [cliente, daPlataforma]);
}
