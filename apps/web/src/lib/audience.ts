/**
 * Audiência: a quem um recurso da plataforma está associado (modelo C dos Espaços e,
 * desde 21/09, dos squads). `tenantIds` vazio e `allClients` falso = Interno, só a MJV
 * vê; `allClients` = Geral; lista = só esses clientes.
 *
 * Em string visível é sempre "cliente", nunca "tenant" (glossário do vault, §4). Nasceu
 * em `features/workspaces/lib/filter-workspaces.ts`; subiu para cá quando o squad passou
 * a ter a mesma associação (spec `2026-09-21-audiencia-do-squad-design.md` §5.1).
 */
export interface Audience {
  tenantIds: string[];
  allClients: boolean;
  /** Só do squad (22/09): os agentes leem a personalização do cliente da sessão. Não
      muda quem vê; mora aqui porque chega no mesmo mapa da API. Spec
      `2026-09-22-personalizacao-do-cliente-design.md` §2.1. */
  personalizar?: boolean;
}

export type AudienceLike = Partial<Audience>;

export const INTERNAL_AUDIENCE: Audience = { tenantIds: [], allClients: false };
export const GENERAL_AUDIENCE: Audience = { tenantIds: [], allClients: true };

export function isInternalAudience(a: AudienceLike): boolean {
  return !a.allClients && (a.tenantIds?.length ?? 0) === 0;
}

/** Rótulo curto do selo: `Geral` · `Interno` · `1 cliente` · `N clientes`. */
export function describeAudience(a: AudienceLike): string {
  if (a.allClients) return "Geral";
  const n = a.tenantIds?.length ?? 0;
  if (n === 0) return "Interno";
  return n === 1 ? "1 cliente" : `${n} clientes`;
}

/** A variante do `Badge` do selo: Interno é o estado "nada ainda" e vai no tom
    neutro (`default`, o `bg-muted` do DS); Geral e a lista de clientes são
    informação e vão no `outline` (usuário, 22/09). */
export function audienceTone(a: AudienceLike): "default" | "outline" {
  return isInternalAudience(a) ? "default" : "outline";
}

/** Sem audiência (sem linha no banco) é Interno: ninguém fora da MJV vê. */
export function isVisibleTo(a: AudienceLike | undefined, tenantId: string): boolean {
  if (!a) return false;
  if (a.allClients) return true;
  return (a.tenantIds ?? []).includes(tenantId);
}
