import { Fragment } from 'react';
import { Plus, Search } from 'lucide-react';
import { Separator } from '@aira/ui/components/separator';
import { MjvLogo } from '@aira/ui/components/mjv-logo';
import {
  CollapsibleAside,
  CollapsibleAsideItem,
  CollapsibleAsideSection,
} from '@/components/shared/CollapsibleAside';
import {
  AcaoDoGrupo,
  GrupoDeClientes,
  LinhaDeLista,
  tenantInitials,
} from '@/components/shared/GrupoDeClientes';
import type { Tenant } from '@/features/tenants/types';
import type { SettingsTab, TabDef } from '../hooks/use-settings-navigation';

interface SettingsAsideProps {
  isMjvAdmin: boolean;
  visibleTabs: TabDef[];
  activeTab: SettingsTab;
  /** Quando true, nenhum tab aparece como ativo (drill-in tem foco). */
  showTenantDrillIn: boolean;
  tenants: Tenant[];
  currentTenantId: string | null;
  /** mjvTeam ativo (`'mjv'` = equipe interna). Null = nenhum. */
  currentMjvTeamId: string | null;
  onSelectTab: (tab: SettingsTab) => void;
  onSelectTenant: (id: string) => void;
  onSelectMjvTeam: (id: string) => void;
  onCreateTenant: () => void;
  onSearchTenants?: () => void;
}

/**
 * Sidebar do SettingsView — só o CONTEÚDO. A casca (largura animada, rail com
 * tooltip, rótulo que desbota) mora no `CollapsibleAside`, dividida com a
 * `LibraryAside`.
 *
 * O que mudou na unificação (2026-09-02): o rail passou de 48px para 64px (o
 * ícone encostava no divider), os itens ganharam tooltip no rail, e o ativo
 * deixou de mudar o peso da fonte — trocar o peso muda a largura da linha e
 * desloca as vizinhas, que no rail é visível.
 *
 * Estado de collapse vem do PageSidebarLayout; o chevron vive no layout.
 */
export function SettingsAside({
  isMjvAdmin,
  visibleTabs,
  activeTab,
  showTenantDrillIn,
  tenants,
  currentTenantId,
  currentMjvTeamId,
  onSelectTab,
  onSelectTenant,
  onSelectMjvTeam,
  onCreateTenant,
  onSearchTenants,
}: SettingsAsideProps) {
  return (
    <CollapsibleAside label={isMjvAdmin ? 'Gerenciamento' : 'Conta'} width={260}>
      {visibleTabs.map((tab, index) => (
        <Fragment key={tab.id}>
          {tab.dividerBefore && index > 0 && (
            <div className="border-t border-border/50 my-1" aria-hidden />
          )}
          <CollapsibleAsideItem
            icon={tab.icon}
            label={tab.label}
            active={!showTenantDrillIn && activeTab === tab.id}
            onClick={() => onSelectTab(tab.id)}
          />
        </Fragment>
      ))}

      {/* Internos (MJV-only) — pseudo-tenant "MJV" pra gestão da equipe interna.
          Item solto (sem header de grupo) — padrão dos itens single-row da sidebar. */}
      {isMjvAdmin && (
        <CollapsibleAsideSection>
          <Separator className="my-2" />
          <div className="flex flex-col gap-1">
            <LinhaDeLista
              selected={currentMjvTeamId === 'mjv'}
              onClick={() => onSelectMjvTeam('mjv')}
              leading={
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
                  <MjvLogo className="h-1 w-auto" />
                </span>
              }
              title="Internos"
            />
          </div>
        </CollapsibleAsideSection>
      )}

      {/* Clientes — visível pro mjv-admin (todos) e pro mjv-member (filtrado pelo
          scope no caller). Botão '+' é só do mjv-admin. customer-* recebe tenants
          vazio e o grupo nem renderiza. */}
      {tenants.length > 0 && (
        <CollapsibleAsideSection>
          <Separator className="my-2" />
          <GrupoDeClientes
            clientes={tenants}
            selecionado={currentTenantId}
            onSelect={onSelectTenant}
            acoes={
              isMjvAdmin && (
                <>
                  {onSearchTenants && (
                    <AcaoDoGrupo label="Buscar cliente" onClick={onSearchTenants}>
                      <Search className="size-3.5" />
                    </AcaoDoGrupo>
                  )}
                  <AcaoDoGrupo label="Adicionar cliente" onClick={onCreateTenant}>
                    <Plus className="size-3.5" />
                  </AcaoDoGrupo>
                </>
              )
            }
          />
        </CollapsibleAsideSection>
      )}
    </CollapsibleAside>
  );
}

// Reexport pra uso externo (PageHeader também precisa).
export { tenantInitials };
