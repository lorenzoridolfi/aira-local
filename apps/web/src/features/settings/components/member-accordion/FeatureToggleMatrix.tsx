// FeatureToggleMatrix — §3.9 do design doc. Visível em ambos viewerContexts:
//   - customer: customer-admin vendo customer-members; toggle por user (revoke).
//   - mjv: mjv-admin no drill-in interno MJV; toggles checked+disabled
//     (mjv-* não tem feature opt-out individual — §13 C1).
//
// A flag do member é independente do tenant (spec `ferramentas-so-no-tenant`):
// o `tenant.tools_enabled` decide o menu e a área, NÃO é teto nem é cascateado
// para cá. O toggle de cada member reflete e edita só a flag individual dele.
//
// A Pesquisa Quali (recurso de Personas) tem toggle aqui também, logo depois de
// Personas, e a flag é `pesquisa_quali` — que nas flags do usuário é a Quali, e
// não mais nome antigo de Personas (`legacyNamesForSession`).
//
// A flag tem o nome da tool (`personas_sinteticas`, não 'Personas'): é a chave
// que o `useCanUseFeature` consulta. Os nomes antigos ainda são LIDOS,
// agregados por OR (ver feature-flag-alias).
//
// A matriz lista TODAS as tools: o plano não tem ferramentas nem é teto
// (spec `ferramentas-so-no-tenant`, D-2).

import { CardItemToggle } from '@aira/ui/components/card-item-toggle';
import { LayoutGrid } from '@aira/ui/components/layout-grid';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@aira/ui/components/tooltip';
import { Info } from 'lucide-react';
import type { Member } from '@/features/settings/types';
import { RECURSO_META, TOOL_META } from '@/features/tenants/tools-meta';
import { legacyNamesForSession, resolveFlagWithLegacy } from '@/features/tenants/feature-flag-alias';
import type { FeatureFlag, TenantToolsEnabled } from '@/features/tenants/types';

interface Props {
  member: Pick<Member, 'id'>;
  /** Feature flags atuais do membro (do banco). null = todas habilitadas. */
  featureFlags?: FeatureFlag[] | null;
  tenantId?: string; // mantém para backward compat mas não é mais usado internamente
  /** Featureflag global do cliente. Mantida por backward-compat; NÃO
   *  influencia o toggle individual (não é teto — vide cabeçalho). */
  toolsEnabled?: TenantToolsEnabled;
  /** Contexto do viewer. Em 'mjv' os toggles ficam checked+disabled (mjv-*
   *  não tem revoke individual em v1 — §13 C1). */
  viewerContext?: 'customer' | 'mjv';
  /** Callback para persistir mudança. Quando ausente, toggles ficam disabled. */
  onFeatureFlagChange?: (flags: FeatureFlag[]) => void;
}

export function FeatureToggleMatrix({ member, featureFlags, tenantId, toolsEnabled, viewerContext = 'customer', onFeatureFlagChange }: Props) {
  // featureFlags null = todas habilitadas (default permissivo). A chave da tool
  // vem primeiro; o nome legado só responde por quem ainda não passou pelo
  // backfill (ver features/tenants/feature-flag-alias).
  const isEnabled = (toolKey: string): boolean => {
    if (!featureFlags) return true;
    const resolvido = resolveFlagWithLegacy(
      toolKey,
      (nome) => featureFlags.find((f) => f.name === nome)?.enable,
      legacyNamesForSession(toolKey),
    );
    return resolvido ?? true;
  };

  // Troca só a flag tocada e preserva as demais. O array guarda também flags que
  // não são tool (`demo_febraban`), e reescrevê-lo só com a lista desta matriz
  // as apagava a cada clique.
  const toggle = (toolKey: string) => {
    if (!onFeatureFlagChange) return;
    const next: FeatureFlag = { name: toolKey, enable: !isEnabled(toolKey) };
    const base = featureFlags ?? [];
    const newFlags = base.some((f) => f.name === toolKey)
      ? base.map((f) => (f.name === toolKey ? next : f))
      : [...base, next];
    onFeatureFlagChange(newFlags);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium tracking-wide text-muted-foreground/80">
          Permissão de edição
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Info className="size-3 text-muted-foreground/60" data-no-row-toggle />
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-[260px]">
            Ligado: o usuário pode criar e editar nesta ferramenta. Desligado: a ferramenta fica somente leitura; o usuário vê o conteúdo, mas não altera.
          </TooltipContent>
        </Tooltip>
      </div>
      <LayoutGrid cols={4} gap="sm" data-no-row-toggle>
        {TOOL_META.flatMap((tool) => [
          tool,
          // Cada recurso vem logo depois da tool que o contém.
          ...RECURSO_META.filter(({ dentroDe }) => dentroDe === tool.key),
        ]).map(({ key, label, icon }) => {
          // Override individual independente da flag global (Inc. 3 / FF-17,18):
          // o toggle exibe e edita só a flag do próprio member; a flag global do
          // tenant não é teto nem cascateia.
          const checked = viewerContext === 'mjv' ? true : isEnabled(key);
          const disabled = viewerContext === 'mjv' || !onFeatureFlagChange;
          return (
            <CardItemToggle
              key={key}
              size="xs"
              title={label}
              icon={icon}
              checked={checked}
              onCheckedChange={() => {
                if (disabled) return;
                toggle(key);
              }}
              disabled={disabled}
              aria-label={checked ? `Deixar ${label} somente leitura` : `Permitir edição em ${label}`}
            />
          );
        })}
      </LayoutGrid>
    </div>
  );
}
