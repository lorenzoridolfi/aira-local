// Ponte para o vocabulário antigo das feature flags individuais.
//
// A flag da área de Personas já foi gravada com três nomes diferentes: o RÓTULO
// da tool ('Personas', 'Pesquisa Quali') e, depois da unificação das tools, a
// chave `pesquisa_quali`, que deixou de existir. Tudo isso hoje é uma tool só,
// `personas_sinteticas`, e uma revogação gravada com qualquer um daqueles nomes
// precisa seguir valendo.
//
// Só LEITURA usa este mapa. A escrita grava sempre a chave da tool, e a cascata
// do api-app remove as entradas legadas. Depois do backfill nos três ambientes
// (ver RUNBOOK em .specs/features/tools-cliente-workspaces-ai-squad/), este
// arquivo sai.

import type { TenantToolsEnabled } from './types';

/** Chave da tool → nomes com que ela já foi gravada. */
export const LEGACY_FLAG_ALIAS: Readonly<Record<string, readonly string[]>> = {
  personas_sinteticas: ['Personas', 'Pesquisa Quali', 'pesquisa_quali'],
};

/** Nomes legados equivalentes a uma chave de tool. Vazio quando não há. */
export function legacyNamesFor(key: string): readonly string[] {
  return LEGACY_FLAG_ALIAS[key] ?? [];
}

/** A Pesquisa Quali do cliente: recurso que o mjv-admin desliga no drill-in. */
export const QUALI_KEY = 'pesquisa_quali';

/**
 * Os nomes legados que valem na SESSÃO (`user.featureFlags`), nas flags
 * individuais do membro (matriz) e no `tools_enabled` do cliente: os de
 * `legacyNamesFor`, menos `pesquisa_quali`.
 *
 * Desde 24/09 `pesquisa_quali` voltou a ter dono nesses mapas: é a Quali, que
 * desabilita os botões de pesquisa sem esconder a área. Somá-la por
 * OR a Personas faria a Quali ligada ressuscitar Personas desligada. No plano
 * (`plans.feature_flags`) ela segue sendo só o nome antigo de Personas, e ali
 * vale `legacyNamesFor`.
 */
export function legacyNamesForSession(key: string): readonly string[] {
  return legacyNamesFor(key).filter((nome) => nome !== QUALI_KEY);
}

/**
 * Resolve uma tool a partir de um lookup por nome, agregando por **OR**: a tool
 * vale ligada se a chave OU qualquer nome legado estiver ligado.
 *
 * O OR não é detalhe de implementação, é a regra de negócio da fusão: Personas e
 * Pesquisa Quali viraram uma tool só, e quem tinha QUALQUER uma das duas não
 * pode perder acesso. Por isso a chave própria é mais um termo do OR e não vence
 * sozinha — `personas_sinteticas: false` com `pesquisa_quali: true` dá `true`.
 *
 * Devolve `undefined` quando nenhum dos nomes foi gravado: quem decide o default
 * é o chamador.
 *
 * `legados` troca a lista de nomes antigos: a sessão e o cliente passam
 * `legacyNamesForSession`, porque neles `pesquisa_quali` é a Quali, não Personas.
 */
export function resolveFlagWithLegacy(
  key: keyof TenantToolsEnabled | string,
  lookup: (name: string) => boolean | undefined,
  legados: readonly string[] = legacyNamesFor(key),
): boolean | undefined {
  const nomes = [key, ...legados];
  let encontrado: boolean | undefined;
  for (const nome of nomes) {
    const valor = lookup(nome);
    if (valor === undefined) continue;
    if (valor) return true;
    encontrado = false;
  }
  return encontrado;
}
