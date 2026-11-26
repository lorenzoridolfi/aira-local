import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import type { Tenant, TenantUpdate } from '@/features/tenants/types';
import type { Member } from '@/features/settings/types';
import { MembersList } from './MembersList';
import { PendingInvitationsSection } from './invitations/PendingInvitationsSection';
import { OperationsPanel } from '@/features/tenants/components/OperationsPanel';
import { TenantCapacitySection } from '@/features/tenants/components/TenantCapacitySection';
import { permissionsForVariant, type ClienteMembersVariant } from '@/features/settings/lib/members-permissions';
import { isMjvEmail } from '@/features/settings/lib/members';
import { useCustomerMembers } from '@/features/tenants/hooks/use-customer-members';
import { useMjvAssignments } from '@/features/tenants/hooks/use-mjv-assignments';
import { useUpdateInternalMemberRole, type InternalMemberRole } from '@/features/admin/hooks/use-update-internal-member-role';
import { useDisableInternalMember } from '@/features/admin/hooks/use-disable-internal-member';
import { useTenantsContext } from '@/providers/TenantsProvider';

interface Props {
  tenant: Tenant;
  onUpdate: (patch: TenantUpdate) => Promise<unknown> | unknown;
  /** Variantes do drill-in:
   *  - 'commercial': mjv-admin atuando num tenant real (default).
   *  - 'operational': mjv-admin no pseudo-tenant 'MJV' interno (sem Cobrança/seats cap).
   *  - 'mjv-member': mjv-member num tenant do seu scope (sem Consumo/Cobrança, read-only). */
  variant?: ClienteMembersVariant;
  /** Substitui a lista de exibição do MembersList (não afeta as ações de CRUD). */
  overrideMembers?: Member[];
  /** Chamado após QUALQUER mutação de membro, para que o dono de `overrideMembers`
   *  revalide sua fonte. Deve ter referência estável (useCallback com deps vazias). */
  onMembersChanged?: () => void;
  /** Mostra o `OperationsPanel` (Cobrança, Consumo, Equipe MJV, Auditoria)
   *  abaixo dos usuários. `false` deixa só a lista de usuários e os convites
   *  pendentes — é o que a tab "Visão geral" do mjv-admin usa, porque o painel
   *  completo já é o drill-in (`/settings/tenant/:id`) e repeti-lo nas duas
   *  telas dobraria as chamadas de rede sem dar informação nova. */
  showOperations?: boolean;
}

/** Por que o convite está bloqueado.
 *
 *  ⚠️ Só trata PAUSADO. O limite de assentos saiu daqui e virou o booleano
 *  `seatsExhausted` do `MembersList`, que é onde a precedência entre os dois
 *  passou a morar — antes esta função e a Visão geral aplicavam a mesma regra
 *  cada uma do seu jeito, e duas cópias de uma precedência divergem na primeira
 *  mudança. A ordem continua a mesma: reativar é pré-requisito de qualquer
 *  convite, então pausado ganha de assento esgotado. */
function resolveInviteDisabledReason(status: Tenant['status']): string | undefined {
  if (status === 'pausado') return 'Reative o cliente para convidar usuários';
  return undefined;
}

// MJV gerenciando um cliente específico — bloco de usuários + operações.
// O snapshot (KPIs + banner) é renderizado fora deste componente, no topo
// do drill-in (vide SettingsView).
export function ClienteMembersDrillIn({ tenant, onUpdate, variant = 'commercial', overrideMembers, onMembersChanged, showOperations = true }: Props) {
  const isOperational = variant === 'operational';
  const isMjvMember = variant === 'mjv-member';
  const hideSeatsCap = isOperational || isMjvMember;
  const { source, actions } = permissionsForVariant(variant);
  // customerMutationCount sobe a cada mutação de cliente (incl. cascata de
  // tools_enabled → feature_flags). Força re-fetch das fontes de membros para
  // refletir as flags recém-persistidas sem reload manual.
  const { customerMutationCount } = useTenantsContext();
  // Qualquer mutação de membro precisa avisar o dono da tela: a lista exibida vem do
  // `overview` (overrideMembers), não de useCustomerMembers — sem esse aviso o re-fetch
  // interno acontece e é descartado, e a tela fica com dados velhos.
  const {
    members: customerMembers,
    invite,
    updateRole,
    remove,
    disable,
    enable,
    updateFeatureFlags,
    invitations,
    invitationsLoading,
    resendInvitation,
    revokeInvitation,
  } = useCustomerMembers(tenant.id, customerMutationCount, onMembersChanged);
  const { updateFeatureFlags: updateMjvFeatureFlags, removeFromCustomer } = useMjvAssignments(tenant.id);
  const { mutate: updateInternalRole } = useUpdateInternalMemberRole();
  const { disable: disableInternal, enable: enableInternal } = useDisableInternalMember();

  // ⚠️ Os convites pendentes entram na conta. Desde que o convite virou entidade
  // (D1), ele reserva assento antes de existir usuário — é a mesma fórmula que o
  // backend aplica (`GetSeatUsageUseCase`: ativos + pendentes não expirados).
  // Sem somá-los, a tela liberaria o botão e o backend recusaria o convite.
  const seatsFull = !hideSeatsCap
    && !!tenant.plan_id
    && customerMembers.length + invitations.length >= tenant.seats_limit;

  const inviteDisabledReason = resolveInviteDisabledReason(tenant.status);

  // overrideMembers substitui apenas a lista de exibição; ações de CRUD vêm sempre de useCustomerMembers.
  const displayMembers = overrideMembers ?? (source === 'customer' ? customerMembers : undefined);

  // Equipe MJV nesse cliente aparece em tenants reais (commercial / mjv-member);
  // não em 'operational' (drill-in interno MJV — a própria lista já é a equipe).
  const showMjvTeam = showOperations && (variant === 'commercial' || isMjvMember);

  // A lista de cima é só de quem é do cliente; todo `@mjv` — consultor alocado
  // ou cadastrado direto no tenant — vai para a "Equipe MJV nesse cliente".
  // As duas saem da MESMA lista exibida, então os despachantes abaixo (que
  // procuram o membro em `displayMembers`) servem às duas sem mudança.
  // Só separa quando a seção MJV aparece: no drill-in interno ('operational')
  // a lista inteira já é a equipe, e na Visão geral (`showOperations=false`)
  // não há seção para recebê-los — separar ali sumiria com os `@mjv` da tela.
  const separaEquipeMjv = source === 'customer' && showMjvTeam;
  const { clienteMembers, mjvTeamMembers } = useMemo(() => {
    if (!displayMembers || !separaEquipeMjv) {
      return { clienteMembers: displayMembers, mjvTeamMembers: [] as Member[] };
    }
    return {
      clienteMembers: displayMembers.filter((m) => !isMjvEmail(m.email)),
      mjvTeamMembers: displayMembers.filter((m) => isMjvEmail(m.email)),
    };
  }, [displayMembers, separaEquipeMjv]);

  // A lista do overview traz também os consultores MJV alocados, e o `id` deles
  // é o da atribuição: mandá-los para `/members/:memberId` dava MEMBER_NOT_FOUND.
  // A flag de um consultor vai para a rota MJV, pelo usuário.
  const changeFeatureFlags = useCallback(
    async (memberId: string, flags: Array<{ name: string; enable: boolean }>) => {
      const mjvUserId = displayMembers?.find((m) => m.id === memberId)?.mjv_user_id;
      if (!mjvUserId) return updateFeatureFlags(memberId, flags);
      await updateMjvFeatureFlags(mjvUserId, flags);
      onMembersChanged?.();
    },
    [displayMembers, updateFeatureFlags, updateMjvFeatureFlags, onMembersChanged],
  );

  // Consultor MJV (mjv_user_id): role e status vão para as rotas da equipe
  // interna — valem em todos os clientes dele —, e remover desfaz só a
  // alocação (D4 de `mjv-admin-gerencia-membros-do-cliente`). Os hooks MJV não
  // emitem toast; o daqui substitui o do useCustomerMembers, e o rethrow deixa
  // a MembersList reverter a atualização otimista.
  const viaMjvOuCliente = useCallback(
    <A extends unknown[]>(
      onCustomer: (memberId: string, ...args: A) => Promise<unknown>,
      onMjv: (mjvUserId: string, ...args: A) => Promise<unknown>,
      erro: string,
    ) =>
      async (memberId: string, ...args: A): Promise<void> => {
        const mjvUserId = displayMembers?.find((m) => m.id === memberId)?.mjv_user_id;
        if (!mjvUserId) {
          await onCustomer(memberId, ...args);
          return;
        }
        try {
          await onMjv(mjvUserId, ...args);
        } catch (err) {
          toast.error(erro);
          throw err;
        }
        onMembersChanged?.();
      },
    [displayMembers, onMembersChanged],
  );

  const changeRole = viaMjvOuCliente(
    (id, role: string) => updateRole(id, role),
    (id, role: string) => updateInternalRole(id, role as InternalMemberRole),
    'Não foi possível alterar a role do consultor',
  );
  const removeMember = viaMjvOuCliente(remove, removeFromCustomer, 'Não foi possível remover o consultor do cliente');
  const deactivate = viaMjvOuCliente(disable, disableInternal, 'Não foi possível desativar o consultor');
  const reactivate = viaMjvOuCliente(enable, enableInternal, 'Não foi possível reativar o consultor');

  // Mesmas ações da lista de cima: o mjv-admin segue gerenciando o `@mjv`
  // depois que ele mudou de seção (mjv-member recebe `actions` read-only).
  const memberActions = source === 'customer'
    ? {
        onChangeRole: changeRole,
        onRemove: removeMember,
        onDeactivate: deactivate,
        onReactivate: reactivate,
        onFeatureFlagChange: changeFeatureFlags,
      }
    : {};

  return (
    <div className="flex flex-col gap-6">
      <div className="pt-6">
        <MembersList
          seatsLimit={tenant.seats_limit}
          hideSeatsCap={hideSeatsCap}
          inviteDisabledReason={inviteDisabledReason}
          seatsExhausted={seatsFull}
          welcomeEmailEnabled={tenant.welcome_email_auto !== false}
          onWelcomeEmailChange={(next) => onUpdate({ welcome_email_auto: next })}
          tenantId={tenant.id}
          source={source}
          actions={actions}
          toolsEnabled={tenant.tools_enabled}
          members={clienteMembers}
          // ⚠️ O `@mjv` cadastrado no tenant sai da lista mas segue ocupando
          // assento no backend: o número exibido é o mesmo do `seatsFull`.
          seatsUsed={source === 'customer' ? customerMembers.length : undefined}
          onInvite={source === 'customer' ? invite : undefined}
          {...memberActions}
        />

        {/* D12 — a mesma seção existe nas duas telas. Sem ela no drill-in, o
            mjv-admin cria convites que não vê nem revoga: eles ocupam assento e
            não aparecem em lugar nenhum até alguém aceitar. Só para clientes —
            o pseudo-tenant interno MJV não tem convite por link. */}
        {source === 'customer' && (
          <div className="pt-6">
            <PendingInvitationsSection
              invitations={invitations}
              loading={invitationsLoading}
              onResend={resendInvitation}
              onRevoke={revokeInvitation}
              canManage={actions.canInvite}
            />
          </div>
        )}
      </div>
      {showOperations && (
        <OperationsPanel
          hideBilling={isOperational || isMjvMember}
          hideUsage={isMjvMember}
          mjvTeam={showMjvTeam ? {
            count: mjvTeamMembers.length,
            content: (
              <MembersList
                source={source}
                actions={actions}
                members={mjvTeamMembers}
                tenantId={tenant.id}
                toolsEnabled={tenant.tools_enabled}
                hideHeader
                hideSeatsCap
                {...memberActions}
              />
            ),
          } : undefined}
          tenantId={tenant.id}
          // Capacidade: só o mjv-admin num tenant real define os tetos.
          capacity={variant === 'commercial'
            ? <TenantCapacitySection tenant={tenant} onUpdate={onUpdate} />
            : undefined}
        />
      )}
    </div>
  );
}
