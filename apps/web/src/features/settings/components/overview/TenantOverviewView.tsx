// Orquestrador da tab "Visão geral" — a única superfície admin do customer-admin.
// Combina, em ordem visual:
// - MembersList (customer-* da própria organização, ações da variante customer-admin)
//
// Nada mais: o OperationsPanel saiu daqui. A única seção dele que sobrava para o
// customer-admin era Auditoria, e ela não é dele — `GET /admin/customers/:id/audit-events`
// é @Roles('mjv-admin','mjv-member') (customers.controller.ts), então a seção só rendia
// 403. A spec de org-access-management já listava "Auditoria exibida ao Customer Admin"
// em Out of Scope. Se um dia o cliente puder ver auditoria, será por rota escopada no
// token (RN-OAM-002) — nunca pelo :customerId da URL.
//
// Status do tenant é exibido no actions do PageHeader (SettingsView).
// Execuções recentes saiu do escopo MVP do customer-admin.
// Storage + Tokens foram removidos do MVP do customer-admin (ficam só no drill-in MJV).
//
// Os dados vêm do `useOrgAccess` (rota self-scoped), NÃO do `useTenants()`: aquele
// provider só busca clientes quando o usuário é MJV, e `GET /admin/customers` é
// exclusivo de perfis MJV — para o customer-admin a lista era sempre vazia e a tela
// parava num "Carregando…" permanente (NFR-OAM-001).

import { Skeleton } from '@aira/ui/components/skeleton';
import { ErrorState } from '@aira/ui/components/error-state';
import { MembersList } from '../MembersList';
import { PendingInvitationsSection } from '../invitations/PendingInvitationsSection';
import { permissionsForVariant } from '../../lib/members-permissions';
import { useOrgAccess } from '../../hooks/use-org-access';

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

export function TenantOverviewView() {
  const {
    organizationId,
    organizationStatus,
    members,
    seatsUsed,
    seatsLimit,
    loading,
    error,
    refresh,
    invite,
    changeRole,
    remove,
    changeFeatureFlags,
    invitations,
    invitationsLoading,
    resendInvitation,
    revokeInvitation,
  } = useOrgAccess();

  // Os dois estados abaixo são da PRIMEIRA carga, por isso a condição olha
  // `organizationId` e não só `loading`: cada mutação invalida a chave do
  // `useFetch` e reabre o `loading`, e trocar a lista por um esqueleto a cada
  // convite ou remoção seria pisca-pisca. Com dados em mãos, a lista fica —
  // uma falha de revalidação já chega ao usuário pelo toast da mutação.
  if (!organizationId) {
    if (loading) return <MembersSkeleton />;

    // AC OAM-US-01.4 — falha de carga mostra o erro e a ação de repetir, nunca
    // um estado de carregamento que não termina.
    return (
      <ErrorState
        title="Não foi possível carregar os usuários"
        description={error ? 'Verifique sua conexão e tente de novo.' : undefined}
        action={{ label: 'Tentar de novo', onClick: refresh }}
      />
    );
  }

  const { source, actions } = permissionsForVariant('customer-admin');

  // ⚠️ PRECEDÊNCIA (RN-CLA-025): pausado é o bloqueio mais forte e vem primeiro.
  // Uma organização pausada não convida nem com assento sobrando, e mandá-la
  // "contratar mais assentos" seria conselho inútil. Os dois sinais são
  // separados para que a lista aplique essa ordem sem precisar interpretar texto.
  const inviteDisabledReason =
    organizationStatus === 'pausado' ? 'Reative o cliente para convidar usuários' : undefined;

  // `seatsLimit === null` é PLANO SEM TETO: nunca esgota, e é o que o backend
  // devolve para organização sem plano — o mesmo valor que faz o cap do convite
  // não ser aplicado. Antes o DTO achatava esse `null` em `0`, e o `0` era lido
  // como "zero assentos": o Customer Admin de um tenant sem plano não conseguia
  // convidar ninguém, embora a API aceitasse o convite.
  //
  // `0` continua significando zero assentos de verdade, e esgota.
  const seatsExhausted = seatsLimit !== null && seatsUsed >= seatsLimit;
  const mostrarAvisoDeAssentos = seatsExhausted && !inviteDisabledReason;

  return (
    <div className="flex flex-col gap-6">
      <MembersList
        members={members}
        seatsUsed={seatsUsed}
        seatsLimit={seatsLimit}
        inviteDisabledReason={inviteDisabledReason}
        seatsExhausted={seatsExhausted}
        tenantId={organizationId}
        source={source}
        actions={actions}
        onInvite={invite}
        onChangeRole={changeRole}
        onRemove={remove}
        onFeatureFlagChange={changeFeatureFlags}
      />

      {/* Aviso acionável fora do tooltip — o tooltip da lista é alcançável por
          teclado justamente por não ter conteúdo interativo dentro.
          🚫 Sem CTA de upgrade: o destino (mailto do comercial? URL de planos?)
          é decisão de produto ainda não tomada — ponto aberto 6 da spec. O texto
          abaixo aponta a única saída que o cliente já consegue executar sozinho;
          quando o destino existir, ele entra aqui como <Button asChild><a…>. */}
      {mostrarAvisoDeAssentos && (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
        >
          Todos os {seatsLimit} assentos estão ocupados, contando os convites pendentes. Revogue um
          convite abaixo ou fale com quem cuida do contrato para liberar mais assentos.
        </p>
      )}

      <PendingInvitationsSection
        invitations={invitations}
        loading={invitationsLoading}
        onResend={resendInvitation}
        onRevoke={revokeInvitation}
        canManage={actions.canInvite}
      />
    </div>
  );
}
