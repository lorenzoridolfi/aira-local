import { useCallback, useState } from 'react';
import { Card } from '@aira/ui/components/card';
import type { Tenant, TenantUpdate } from '@/features/tenants/types';
import { TenantSnapshotHeader } from '@/features/tenants/components/TenantSnapshotHeader';
import { TenantStoragePanel } from '@/features/tenants/components/TenantStoragePanel';
import { TenantTokensPanel } from '@/features/tenants/components/TenantTokensPanel';
import { TenantToolsPanel } from '@/features/tenants/components/TenantToolsPanel';
import { useCustomerOverview } from '@/features/admin/hooks/use-customer-overview';
import { overviewMemberToMember } from '@/features/admin/types/customer-overview';
import { useTenantsContext } from '@/providers/TenantsProvider';
import { ClienteMembersDrillIn } from './ClienteMembersDrillIn';
import { InternalMembersDrillIn } from './InternalMembersDrillIn';

interface Props {
  currentTenant: Tenant;
  isMjvMember: boolean;
  isMjvInternal: boolean;
  onUpdate: (id: string, patch: TenantUpdate) => Promise<unknown> | unknown;
}

export function TenantDrillInContent({ currentTenant, isMjvMember, isMjvInternal, onUpdate }: Props) {
  // customerMutationCount sobe a cada mutação de cliente (incl. cascata de
  // tools_enabled → feature_flags dos usuários). Usado como gatilho de refetch
  // para que as listas de membros reflitam as flags recém-persistidas.
  const { customerMutationCount } = useTenantsContext();

  // Mutação de MEMBRO (convite, role, remoção, desativar/reativar, flags) não mexe em
  // `customerMutationCount` — aquele contador é de mutação de CLIENTE. Sem este segundo
  // contador, o overview (que alimenta a lista exibida) nunca revalidava após um convite.
  // Ambos só crescem, então somar não colide.
  const [membersVersion, setMembersVersion] = useState(0);
  const handleMembersChanged = useCallback(() => setMembersVersion((v) => v + 1), []);

  // Internos MJV não têm overview de cliente — hook recebe undefined → sem fetch.
  const { data: overview } = useCustomerOverview(
    isMjvInternal ? undefined : currentTenant.id,
    customerMutationCount + membersVersion,
  ).useData();

  return (
    <div className="flex flex-col gap-6">
      {/* mjv-member: drill-in enxuto — só MembersList + Auditoria.
          mjv-internal: só tools + MembersList + ops (sem snapshot, sem storage/tokens).
          mjv-admin: snapshot + storage/tokens/tools + MembersList + ops completos. */}
      {!isMjvMember && !isMjvInternal && (
        <TenantSnapshotHeader
          tenant={currentTenant}
          overrideKpis={overview ? {
            mrrBrl: overview.kpis.mrrBrl,
            aiCostBrl: overview.kpis.aiCostBrl,
            marginBrl: overview.kpis.marginBrl,
            healthScore: overview.kpis.healthScore,
          } : undefined}
          overridePayment={overview?.payment}
        />
      )}
      {!isMjvMember && (
        <Card className="rounded-lg p-3 gap-3">
          {!isMjvInternal && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <TenantStoragePanel
                tenant={currentTenant}
                overrideData={overview ? { usedGb: overview.kpis.storageUsedGb, limitGb: overview.kpis.storageLimitGb } : undefined}
              />
              <TenantTokensPanel
                tenant={currentTenant}
                overrideData={overview ? {
                  consumed: overview.kpis.aiTokensConsumed,
                  limit: overview.kpis.aiTokensLimit,
                  breakdown: overview.kpis.aiTokensBreakdown,
                } : undefined}
              />
            </div>
          )}
          {/* As tools do cliente: todas, sem teto do plano (D-2). */}
          <TenantToolsPanel
            tenant={currentTenant}
            onUpdate={(patch) => onUpdate(currentTenant.id, patch)}
          />
        </Card>
      )}
      {isMjvInternal ? (
        <InternalMembersDrillIn />
      ) : (
        <ClienteMembersDrillIn
          tenant={currentTenant}
          onUpdate={(patch) => onUpdate(currentTenant.id, patch)}
          variant={isMjvMember ? 'mjv-member' : 'commercial'}
          overrideMembers={overview ? overview.members.map(overviewMemberToMember) : undefined}
          onMembersChanged={handleMembersChanged}
        />
      )}
    </div>
  );
}
