// TenantAssignmentsPanel — §3.10 do design doc. Visível APENAS quando
// viewerContext='mjv' (drill-in da equipe interna).
//
// Layout: só Permissões (CardToggles). A atribuição de clientes vive
// inline no MembersList (DropdownButton na coluna "Clientes" — só pra
// mjv-member, que tem scope; mjv-admin tem acesso total por definição).
//
// Estado local — mutações ficam em memória (não persistem).

import { useState } from 'react';
import { CardItemToggle } from '@aira/ui/components/card-item-toggle';
import { LayoutGrid } from '@aira/ui/components/layout-grid';
import { ArrowUpRightFromSquare } from 'lucide-react';
import type { Tenant, TenantToolsEnabled } from '@/features/tenants/types';
import { TOOL_META, resolveToolsEnabled } from '@/features/tenants/tools-meta';
import type { MjvTeamMember } from '@/mocks';
import type { AppRole } from '@/providers/AuthProvider';

interface Props {
  member: MjvTeamMember;
  /** Featureflag global do tenant atual. Tools off globalmente aparecem
   *  off+disabled aqui também (espelha TenantToolsPanel). */
  toolsEnabled?: TenantToolsEnabled;
}

// Formato do summary de clientes atribuídos:
//   mjv-admin      → "todos"  (acesso total por definição §5.1, sem scope)
//   0 selecionados → "nenhum"
//   todos tenants  → "todos"
//   1              → "Itaú"
//   2              → "Itaú, Bradesco"
//   3+             → "Itaú, Bradesco (...)"
//
// Exportado pra reuso no dropdown de "Clientes" do MembersList (ctx mjv).
export function summarizeScope(
  scope: string[],
  tenants: Tenant[],
  appRole?: AppRole,
): string {
  if (appRole === 'mjv-admin') return 'todos';
  if (scope.length === 0) return 'nenhum';
  if (tenants.length > 0 && scope.length === tenants.length) return 'todos';
  const names = scope
    .map((id) => tenants.find((t) => t.id === id)?.name)
    .filter((n): n is string => Boolean(n));
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]}, ${names[1]}`;
  return `${names[0]}, ${names[1]} (...)`;
}

export function TenantAssignmentsPanel({ member, toolsEnabled }: Props) {
  const [canPublish, setCanPublish] = useState<boolean>(
    member.mjv_can_publish ?? false,
  );

  // Mesma lógica do TenantToolsPanel: tool ausente no gravado vale ligada.
  // Mjv-* não tem opt-out individual (§13 C1), então toggles ficam disabled
  // independente do estado global — são informativos, espelhando o painel topo.
  const effectiveTools = resolveToolsEnabled(toolsEnabled);

  return (
    <div className="flex flex-col gap-2" data-no-row-toggle>
      <div className="text-[10px] font-medium tracking-wide text-muted-foreground/80">
        Permissões
      </div>
      <LayoutGrid cols={4} gap="sm">
        <CardItemToggle
          size="xs"
          title="Publicar"
          icon={<ArrowUpRightFromSquare />}
          checked={canPublish}
          onCheckedChange={setCanPublish}
          aria-label="Permitir publicar"
        />
        {/* Tools globais — apenas leitura (mjv-* sem opt-out individual §13 C1).
            Visual espelha FeatureToggleMatrix (drill-in commercial):
            - tool OFF globalmente: disabled=true → DS esconde Switch.
            - tool ON globalmente: disabled=false + handler no-op → Switch visível ON,
              clique absorvido (mjv-* não tem revoke individual). */}
        {TOOL_META.map(({ key, label, icon }) => {
          const globallyOn = effectiveTools[key];
          return (
            <CardItemToggle
              key={key}
              size="xs"
              title={label}
              icon={icon}
              checked={globallyOn}
              onCheckedChange={() => {}}
              disabled={!globallyOn}
            />
          );
        })}
      </LayoutGrid>
    </div>
  );
}
