/**
 * O `tenants.capacity_limits` gravado: os tetos de uso do cliente, definidos
 * pelo mjv-admin no drill-in (accordion "Capacidade").
 *
 * Cada teto conta o TOTAL acumulado, sem reset por período. `null`, chave
 * ausente ou coluna NULL valem ilimitado — os clientes anteriores à coluna
 * seguem sem restrição.
 *
 * Por ora só se grava e se lê: a aplicação dos tetos nas features
 * (api-personas-sinteticas-quali) é etapa posterior.
 */
export interface TenantCapacityLimits {
  /** Grupos de persona no cliente. */
  personas_grupos_max: number | null;
  /** Personas dentro de um mesmo grupo. */
  personas_por_grupo_max: number | null;
  /** Pesquisas quali no cliente. */
  pesquisas_quali_max: number | null;
}
