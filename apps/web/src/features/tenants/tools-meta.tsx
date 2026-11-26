// Metadata canônica das tools do produto — fonte única consumida pelo
// drill-in MJV→cliente (TenantToolsPanel) e pela matriz de permissões do
// membro (FeatureToggleMatrix).
// Quando uma tool nova entrar ou sair, atualizar só aqui — e o par no backend:
// `domain/shared/tenant-tools.types.ts`, `TOOL_KEYS` em
// `domain/shared/tenant-tools.ts` e o zod de `update-tenant-tools.dto.ts` do
// api-app.

import { Box, ClipboardPen, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Astroid } from '@/components/icons/astroid';
import { GLOSSARY } from '@/lib/ui/glossary';
import { legacyNamesForSession, resolveFlagWithLegacy } from './feature-flag-alias';
import type { TenantToolsEnabled } from './types';

export interface ToolMeta {
  /** Chave da tool e, ao mesmo tempo, nome da feature flag individual. */
  key: keyof TenantToolsEnabled;
  label: string;
  icon: ReactNode;
}

// Ícones de Espaços e AI Squads são os da sidebar, para a tool ser reconhecida
// nos dois lugares.
// `personas_sinteticas` cobre a ÁREA inteira, o grupo do menu onde a Pesquisa
// Quali também mora. O rótulo é o termo curto do glossário (25/09), e não o
// nome do grupo da sidebar. A Quali tem o próprio interruptor, mas como recurso
// (`RECURSO_META`), não como tool.
export const TOOL_META: readonly ToolMeta[] = [
  { key: 'personas_sinteticas', label: GLOSSARY.PERSONAS, icon: <Users /> },
  { key: 'workspaces', label: GLOSSARY.ESPACOS, icon: <Box /> },
  { key: 'ai_squad', label: GLOSSARY.AI_SQUADS, icon: <Astroid /> },
];

/**
 * Um recurso DENTRO de uma tool. A diferença para a tool é o que acontece ao
 * desligar: a tool some (grupo da sidebar, rota, convite da home), o recurso
 * fica na tela com os botões desabilitados e o tooltip do motivo.
 *
 * Também não vive no plano nem na matriz do membro: só o mjv-admin o altera, no
 * drill-in do cliente, e o valor chega a todo usuário pela sessão
 * (`useCanUseFeature`), sem cascata.
 */
export interface RecursoMeta {
  key: 'pesquisa_quali';
  label: string;
  icon: ReactNode;
  /** A tool que o contém: desligada, leva o recurso junto. */
  dentroDe: ToolMeta['key'];
  aoDesligar: 'desabilita';
}

export const RECURSO_META: readonly RecursoMeta[] = [
  {
    key: 'pesquisa_quali',
    label: 'Pesquisa Quali',
    icon: <ClipboardPen />,
    dentroDe: 'personas_sinteticas',
    aoDesligar: 'desabilita',
  },
];

export const DEFAULT_TOOLS_ENABLED: TenantToolsEnabled = {
  personas_sinteticas: true,
  workspaces: true,
  ai_squad: true,
};

/**
 * Completa o `tools_enabled` gravado no cliente. Tool ausente (JSON gravado
 * antes de ela existir) vale ligada, a mesma regra do backend, e chave que não
 * é mais tool (`aira_insights`, `radar_trends`) fica de fora.
 *
 * Os nomes antigos de Personas agregam por OR, menos `pesquisa_quali`, que no
 * cliente voltou a ser a Quali (ver `legacyNamesForSession`). Ela entra no
 * resultado só quando está gravada.
 */
export function resolveToolsEnabled(
  stored?: Partial<TenantToolsEnabled> | null,
): TenantToolsEnabled {
  const gravado = (stored ?? {}) as Record<string, unknown>;
  const lookup = (nome: string) => {
    const valor = gravado[nome];
    return typeof valor === 'boolean' ? valor : undefined;
  };

  const resolved: TenantToolsEnabled = { ...DEFAULT_TOOLS_ENABLED };
  for (const { key } of TOOL_META) {
    const valor = resolveFlagWithLegacy(key, lookup, legacyNamesForSession(key));
    if (valor !== undefined) resolved[key] = valor;
  }
  for (const { key } of RECURSO_META) {
    const valor = lookup(key);
    if (valor !== undefined) resolved[key] = valor;
  }
  return resolved;
}
