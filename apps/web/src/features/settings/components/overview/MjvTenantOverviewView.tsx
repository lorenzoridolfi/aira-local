// Tab "Visão geral" do mjv-admin — a lista de usuários do cliente SELECIONADO,
// com a matriz de permissões recortada pelo plano contratado daquele cliente.
//
// Por que existe, se o drill-in (`/settings/tenant/:id`) já mostra a mesma
// lista: o drill-in é um destino, escolhido cliente a cliente na aside. Esta
// tab acompanha o cliente que o mjv-admin já selecionou no app (o combo), que é
// o mesmo contexto que decide a sidebar e o `x-customer-id` das demais telas.
// Pedido de 21/09/2026 — supera o "Fora de escopo" da spec
// `feature-flags-do-plano-na-lista-de-usuarios`, que mantinha `?tab=overview`
// resolvendo em Dashboard para o mjv-admin.
//
// ⚠️ O cliente vem de `useTenant().currentTenantId`, NÃO do `tenantId` da URL:
// dentro de `/settings` a lista "Clientes" da aside navega para o drill-in (ela
// chama `setActiveTenant`, que é `navigate`), e o `TenantSwitcher` está
// escondido (`AppLayout`: `!isSettings`). O combo é escolhido fora daqui e
// persiste em sessionStorage — por isso o estado vazio abaixo diz onde escolher.

import { useCallback, useState } from 'react';
import { Building2 } from 'lucide-react';
import { Empty, EmptyIcon, EmptyTitle, EmptyDescription } from '@aira/ui/components/empty';
import { Skeleton } from '@aira/ui/components/skeleton';
import { useTenant } from '@/providers/TenantProvider';
import { useTenants } from '@/features/tenants/hooks/use-tenants';
import { useTenantsContext } from '@/providers/TenantsProvider';
import { useCustomerOverview } from '@/features/admin/hooks/use-customer-overview';
import { overviewMemberToMember } from '@/features/admin/types/customer-overview';
import type { TenantUpdate } from '@/features/tenants/types';
import type { ClienteMembersVariant } from '@/features/settings/lib/members-permissions';
import { ClienteMembersDrillIn } from '../ClienteMembersDrillIn';

function MembersSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando usuários">
      <Skeleton className="h-8 w-full max-w-xs" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

interface Props {
  /** Permissões da lista. `commercial` (default) é o mjv-admin, com todas as
      ações; `mjv-member` é a mesma tela somente leitura — as ações que ele tinha
      no drill-in `/settings/tenant/:id`, que deixou de ser dele (spec
      `settings-somente-mjv-admin`, SET-06a). */
  variant?: Extract<ClienteMembersVariant, 'commercial' | 'mjv-member'>;
}

export function MjvTenantOverviewView({ variant = 'commercial' }: Props = {}) {
  const { currentTenantId } = useTenant();
  const { tenants, update } = useTenants();
  // Mutação de CLIENTE (inclui a cascata tools_enabled → feature_flags).
  const { customerMutationCount } = useTenantsContext();
  // Mutação de MEMBRO não mexe no contador acima — sem este segundo, o overview
  // que alimenta a lista nunca revalidava depois de um convite ou de um toggle.
  // Os dois só crescem, então somar não colide. Mesmo par do TenantDrillInContent.
  const [membersVersion, setMembersVersion] = useState(0);
  const handleMembersChanged = useCallback(() => setMembersVersion((v) => v + 1), []);

  // `undefined` quando não há cliente: o hook não dispara fetch nenhum. A
  // chamada fica ANTES de qualquer return para não condicionar hook.
  const { data: overview } = useCustomerOverview(
    currentTenantId ?? undefined,
    customerMutationCount + membersVersion,
  ).useData();

  const tenant = tenants.find((t) => t.id === currentTenantId) ?? null;

  if (!currentTenantId) {
    return (
      <Empty>
        <EmptyIcon>
          <Building2 />
        </EmptyIcon>
        <EmptyTitle>Nenhum cliente selecionado</EmptyTitle>
        <EmptyDescription>
          Escolha um cliente em "Clientes", no menu lateral do aplicativo, para ver os usuários
          dele e as permissões que o plano contratado libera.
        </EmptyDescription>
      </Empty>
    );
  }

  // Há cliente escolhido, mas a lista de clientes ainda não chegou. É carga, e
  // não ausência de escolha — trocar por "nenhum cliente selecionado" aqui
  // acusaria o usuário de não ter feito o que ele acabou de fazer.
  if (!tenant) return <MembersSkeleton />;

  return (
    <ClienteMembersDrillIn
      tenant={tenant}
      onUpdate={(patch: TenantUpdate) => update(tenant.id, patch)}
      variant={variant}
      /* A lista exibida vem do overview (traz `featureFlags` por membro, que o
         `GET /admin/customers/:id/members` não traz); as ações de CRUD seguem
         vindo do `useCustomerMembers` lá dentro. */
      overrideMembers={overview ? overview.members.map(overviewMemberToMember) : undefined}
      onMembersChanged={handleMembersChanged}
      /* Cobrança, Consumo, Equipe MJV e Auditoria continuam só no drill-in. */
      showOperations={false}
    />
  );
}
