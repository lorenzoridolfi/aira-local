import { GENERAL_AUDIENCE, INTERNAL_AUDIENCE, isVisibleTo, type Audience } from "@/lib/audience";
import type { ExpertSquad } from "../types";

export interface SquadAudienceContext {
  /** Qualquer perfil `mjv-*`: é quem recebe o mapa e recorta no front. */
  isMjv: boolean;
  currentTenantId: string | null;
  /** `undefined` = sem linha no banco = Interno. */
  audienceOf: (slug: string) => Audience | undefined;
}

/**
 * O slug do motor de um squad, venha de onde vier: a vitrine e o JSON trazem
 * `engineSlug` (vazio no preview comercial, que não existe no motor); a loja do
 * estúdio usa o próprio slug como `id`. `null` = sem motor, e conta como Geral.
 */
export function engineSlugOfSquad(s: ExpertSquad & { engineSlug?: string }): string | null {
  if ("engineSlug" in s) return s.engineSlug || null;
  return s.id;
}

/**
 * O recorte pelo cliente escolhido no seletor (spec 2026-09-21 §3, pergunta 3).
 *
 * ⚠ Difere de `filterWorkspacesByContext` de propósito: lá o mjv-admin SEM cliente
 * vê só os internos; aqui vê tudo, porque a biblioteca é o lugar de gestão do acervo
 * e esconder o Geral de quem gere o acervo não faz sentido. Não "corrigir". Quem não
 * é MJV recebe a lista como veio: a API já a recortou pelo tenant do claim.
 */
export function filterSquadsByContext<T>(
  items: T[],
  slugOf: (item: T) => string | null,
  ctx: SquadAudienceContext,
): T[] {
  if (!ctx.isMjv) return items;
  if (ctx.currentTenantId === null) return items;
  const tenant = ctx.currentTenantId;
  return items.filter((item) => {
    const slug = slugOf(item);
    return slug === null || isVisibleTo(ctx.audienceOf(slug), tenant);
  });
}

/**
 * Com um cliente escolhido, os squads DELE vêm primeiro: o que foi associado só a
 * ele (ou a ele e a outros, sem ser Geral) é o que ele abriu a biblioteca para
 * ver, e não pode ficar no meio dos oito do acervo pela ordem alfabética. Os
 * demais (Geral e sem motor) seguem atrás, na ordem em que vieram. Sem cliente,
 * ou para quem não é MJV, a lista não muda.
 */
export function sortClientSquadsFirst<T>(
  items: T[],
  slugOf: (item: T) => string | null,
  ctx: SquadAudienceContext,
): T[] {
  if (!ctx.isMjv || ctx.currentTenantId === null) return items;
  const doCliente = associadoAoCliente(slugOf, ctx, ctx.currentTenantId);
  return [...items.filter(doCliente), ...items.filter((i) => !doCliente(i))];
}

/**
 * Só os squads associados ao cliente escolhido: a aba com o nome dele no Squad
 * Studio. Geral, Interno e sem motor ficam de fora, porque a aba diz quem foi
 * associado a ele, e o Geral já está em Todas. A biblioteca não usa este recorte:
 * lá o cliente vê o que pode rodar, e o Geral é dele também.
 */
export function filterClientOwnSquads<T>(
  items: T[],
  slugOf: (item: T) => string | null,
  ctx: SquadAudienceContext,
): T[] {
  if (!ctx.isMjv || ctx.currentTenantId === null) return items;
  return items.filter(associadoAoCliente(slugOf, ctx, ctx.currentTenantId));
}

function associadoAoCliente<T>(
  slugOf: (item: T) => string | null,
  ctx: SquadAudienceContext,
  tenant: string,
): (item: T) => boolean {
  return (item) => {
    const slug = slugOf(item);
    if (slug === null) return false;
    const a = ctx.audienceOf(slug);
    return !!a && !a.allClients && (a.tenantIds ?? []).includes(tenant);
  };
}

/** O que o selo mostra: sem linha é Interno; sem motor é Geral. */
export function audienceForDisplay(
  slug: string | null,
  audienceOf: SquadAudienceContext["audienceOf"],
): Audience {
  if (slug === null) return GENERAL_AUDIENCE;
  return audienceOf(slug) ?? INTERNAL_AUDIENCE;
}
