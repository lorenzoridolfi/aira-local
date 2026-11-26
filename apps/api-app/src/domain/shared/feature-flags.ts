import type { FeatureFlag } from './feature-flag.types';

// Flags ligadas por padrão mesmo quando ausentes do array (default-on).
const DEFAULT_ON = ['workspaces'] as const;

// Ponte para o vocabulário antigo das feature flags individuais.
//
// A flag da área de Personas já foi gravada com três nomes diferentes: o RÓTULO
// da tool ('Personas', 'Pesquisa Quali') e, depois da unificação das tools, a
// chave `pesquisa_quali`, que deixou de existir. Tudo isso hoje é uma tool só,
// `personas_sinteticas`.
//
// Só LEITURA usa este mapa (a sessão e o `resolveTenantTools`). Depois do
// backfill nos três ambientes, este mapa sai.
//
// ⚠️ `pesquisa_quali` foi nome antigo de Personas só no PLANO, que desde a spec
// `ferramentas-so-no-tenant` (30/09/2026) não carrega mais ferramenta — a coluna
// `plans.feature_flags` saiu do banco. Nas flags individuais, no `tools_enabled`
// do cliente e na sessão ela tem dono desde 25/09: é a Pesquisa Quali
// (`QUALI_KEY`), e ali vale `legacyNamesForUser`, o único consumidor de
// `legacyNamesFor`.
export const LEGACY_FLAG_ALIAS: Readonly<Record<string, readonly string[]>> = {
  personas_sinteticas: ['Personas', 'Pesquisa Quali', 'pesquisa_quali'],
};

/** A Pesquisa Quali do cliente: recurso de Personas que o mjv-admin desliga. */
export const QUALI_KEY = 'pesquisa_quali';

/**
 * Todos os nomes legados já gravados para uma chave de tool, `pesquisa_quali`
 * inclusive. Vazio quando não há. É a base de `legacyNamesForUser`, que é o que
 * os consumidores usam.
 */
export function legacyNamesFor(key: string): readonly string[] {
  return LEGACY_FLAG_ALIAS[key] ?? [];
}

/**
 * Os nomes legados que valem nas flags do USUÁRIO (membro e atribuição) e no
 * `tools_enabled`: os de `legacyNamesFor`, menos `pesquisa_quali`.
 *
 * Nesses mapas `pesquisa_quali` é a Quali, um recurso de Personas. Somá-la por
 * OR a Personas faria a Quali ligada ressuscitar Personas desligada; tratá-la
 * como nome antigo de Personas apagaria a Quali.
 */
export function legacyNamesForUser(key: string): readonly string[] {
  return legacyNamesFor(key).filter((nome) => nome !== QUALI_KEY);
}

/**
 * Mapa plano das flags efetivas.
 *
 * A tool que tem nomes legados é agregada por **OR**: vale ligada se a chave OU
 * qualquer nome antigo estiver ligado. Não é detalhe de implementação, é a regra
 * da fusão — Personas e Pesquisa Quali viraram uma tool só, e quem tinha
 * QUALQUER uma das duas não pode perder acesso. Por isso a chave própria é mais
 * um termo do OR e não vence sozinha.
 *
 * Os nomes legados seguem no mapa sob si mesmos: o gate consulta a chave da
 * tool, mas nada quebra se algum consumidor antigo ainda olhar o nome velho.
 */
export function toEffectiveFeatureFlags(
  flags: FeatureFlag[] | null,
): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const key of DEFAULT_ON) map[key] = true;
  for (const f of flags ?? []) map[f.name] = f.enable;

  for (const chave of Object.keys(LEGACY_FLAG_ALIAS)) {
    const presentes = [chave, ...legacyNamesForUser(chave)]
      .map((nome) => map[nome])
      .filter((v): v is boolean => v !== undefined);
    if (presentes.length > 0) map[chave] = presentes.some(Boolean);
  }

  return map;
}

export function defaultOffFeatureFlags(): FeatureFlag[] {
  return DEFAULT_ON.map((name) => ({ name, enable: false }));
}
