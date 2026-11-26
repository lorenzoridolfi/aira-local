import { legacyNamesForUser } from './feature-flags';
import type { TenantToolsEnabled, TenantToolsSettings } from './tenant-tools.types';

/** As tools do cliente, na ordem em que as telas as listam. */
export const TOOL_KEYS: ReadonlyArray<keyof TenantToolsEnabled> = [
  'personas_sinteticas',
  'workspaces',
  'ai_squad',
];

/**
 * As tools do cliente a partir do `tenants.tools_enabled` gravado.
 *
 * É o que decide o menu do sidebar e os guards de área (`tenantTools` na
 * sessão). Espelha o `resolveToolsEnabled` do web, com duas regras:
 *
 * - **NULL ou chave ausente = ligada** (D-7). Cliente novo nasce com NULL e vê
 *   tudo; o plano não carrega mais ferramenta, então não há teto a aplicar.
 * - **Personas soma os nomes legados por OR** (`legacyNamesForUser`): vale
 *   ligada se a chave OU qualquer nome antigo gravado estiver `true`. Só conta
 *   valor booleano. `pesquisa_quali` NÃO entra: no `tools_enabled` ela é a
 *   Pesquisa Quali, um recurso de Personas, e ligá-la não liga a área.
 */
export function resolveTenantTools(
  stored: TenantToolsSettings | Record<string, unknown> | null | undefined,
): TenantToolsEnabled {
  const gravado = (stored ?? {}) as Record<string, unknown>;
  const lookup = (nome: string): boolean | undefined => {
    const valor = gravado[nome];
    return typeof valor === 'boolean' ? valor : undefined;
  };

  const resolved = {} as TenantToolsEnabled;
  for (const tool of TOOL_KEYS) {
    const presentes = [tool, ...legacyNamesForUser(tool)]
      .map(lookup)
      .filter((v): v is boolean => v !== undefined);
    resolved[tool] = presentes.length === 0 ? true : presentes.some(Boolean);
  }
  return resolved;
}
