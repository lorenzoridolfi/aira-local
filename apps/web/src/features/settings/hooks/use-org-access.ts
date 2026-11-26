import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import useFetch from '@/hooks/use-fetch';
import { COPY } from '@/lib/ui/copy';
import type { Member, PendingInvitation } from '@/features/settings/types';
import type { FeatureFlag } from '@/features/tenants/types';

/** Resposta de `GET /app/admin/organization/overview` (contrato do api-app). */
interface OrgOverviewDto {
  organization: { id: string; name: string; status: 'active' | 'trial' | 'disabled' };
  /** `seats.limit === null` = plano sem teto. Não é o mesmo que `0`, que é
   *  zero assentos e bloqueia o convite. */
  seats: { used: number; limit: number | null };
  /** O plano não tem ferramentas (spec `ferramentas-so-no-tenant`): só o nome. */
  plan: {
    name: string;
  } | null;
  members: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    status: string;
    lastAccessAt: string | null;
    /** Flags individuais do membro. `null`/ausente = nenhuma gravada. */
    featureFlags?: FeatureFlag[] | null;
  }>;
}

/** Mesma tradução que o `TenantsProvider` faz para o painel MJV. */
type OrgStatus = 'ativo' | 'trial' | 'pausado';

interface OrgAccessState {
  organizationId: string | null;
  organizationStatus: OrgStatus | null;
  members: Member[];
  seatsUsed: number;
  /** `null` = plano sem teto; o convite não tem cap. `0` = zero assentos. */
  seatsLimit: number | null;
  planName: string | null;
}

interface InvitePayloadItem {
  email: string;
  role?: string;
}

interface InviteResultItem {
  email: string;
  // `'invited'` é o status novo: o convite foi criado e o e-mail com o link de
  // aceite saiu — ninguém virou usuário ainda. Substitui o `'created'` no ramo
  // de cliente, que descrevia um mundo em que o convite já criava a conta.
  status: 'invited' | 'created' | 'duplicate' | 'error' | 'assigned' | 'already_assigned';
  error?: string;
}

const OVERVIEW_PATH = '/app/admin/organization/overview';

const INVITATIONS_PATH = '/app/admin/organization/invitations';

/** Reenviar e revogar não têm rota self-scoped: moram no controller de membros,
 *  onde o `:customerId` é inerte para perfis de cliente (o tenant sai do token).
 *  Ver o comentário no `OrganizationController` do api-app. */
const INVITATION_ACTION_PATH = (organizationId: string, invitationId: string) =>
  `/app/admin/customers/${encodeURIComponent(organizationId)}/invitations/${encodeURIComponent(invitationId)}`;

/** Escrita de flag do membro: rota SELF-SCOPED, sem `:customerId`.
 *
 *  O `PATCH /admin/customers/:id/members/:memberId/feature-flags` segue fechado
 *  ao customer-admin (`@Roles('mjv-admin','mjv-member')`, o D4 de
 *  org-access-management). O que mudou não foi aquele handler: é este, que não
 *  tem o segmento de cliente. O tenant sai do token. */
const MEMBER_FEATURE_FLAGS_PATH = (memberId: string) =>
  `/app/admin/organization/members/${encodeURIComponent(memberId)}/feature-flags`;

const MEMBERS_PATH = (organizationId: string) =>
  `/app/admin/customers/${encodeURIComponent(organizationId)}/members`;

const STATUS_ORG: Record<OrgOverviewDto['organization']['status'], OrgStatus> = {
  active: 'ativo',
  trial: 'trial',
  disabled: 'pausado',
};

const ESTADO_VAZIO: OrgAccessState = {
  organizationId: null,
  organizationStatus: null,
  members: [],
  seatsUsed: 0,
  // Inerte: a Visão geral só renderiza a lista depois de `organizationId` existir
  // (ela devolve esqueleto ou erro antes disso), então este limite nunca chega à
  // tela. `0` em vez de `null` para não afirmar "sem teto" sobre dado ausente.
  seatsLimit: 0,
  planName: null,
};

function dtoToState(dto: OrgOverviewDto): OrgAccessState {
  return {
    organizationId: dto.organization.id,
    organizationStatus: STATUS_ORG[dto.organization.status] ?? null,
    seatsUsed: dto.seats?.used ?? 0,
    // ⚠️ `??` sozinho não serve aqui: ele trataria o `null` — que é informação, e
    // significa "plano sem teto" — igual a campo ausente. Só o `null` EXPLÍCITO
    // do backend libera o cap; ausência vira `0`, que não afirma nada de novo.
    // Achatar os dois num `0` foi o que impediu Customer Admin sem plano de
    // convidar (o backend aceitava; a tela é que bloqueava).
    seatsLimit: dto.seats?.limit === null ? null : (dto.seats?.limit ?? 0),
    planName: dto.plan?.name ?? null,
    members: (dto.members ?? []).map((m) => ({
      id: m.id,
      full_name: m.name,
      email: m.email,
      role: m.role as Member['role'],
      status: m.status === 'inactive' ? 'inactive' : 'active',
      last_access_at: m.lastAccessAt,
      feature_flags: m.featureFlags ?? null,
    })),
  };
}

/**
 * Mensagem que o usuário vê quando uma mutação falha.
 *
 * O corpo de erro do api-app é `{ code, message }`, e o `ApiError.message` traz
 * esse corpo cru. Erro de negócio (`LAST_ACTIVE_ADMIN`, `SEATS_LIMIT_EXCEEDED`)
 * é escrito para a pessoa agir e passa intacto; qualquer outra coisa cai na
 * mensagem genérica, sem vazar rota interna nem status de upstream
 * (NFR-OAM-002).
 */
function mensagemDeNegocio(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  try {
    const corpo = JSON.parse(err.message) as { code?: string; message?: string };
    return corpo?.message ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Fonte de dados da Visão geral do Customer Admin.
 *
 * Lê de uma rota SELF-SCOPED: a organização é a do token, e não há identificador
 * a enviar. É o que separa este hook do `useCustomerMembers`, que parte de um
 * `customerId` que o chamador conhece — premissa que não vale aqui, porque o
 * Customer Admin não tem acesso à lista de clientes (`GET /admin/customers` é
 * exclusivo de perfis MJV, NFR-OAM-001).
 *
 * As mutações reusam as rotas de `/admin/customers/:id/members/*`: o `:id` é
 * inerte para perfis de cliente desde o `@ManagedCustomerId()` no backend, e o
 * hook manda o id da própria organização, vindo do overview.
 */
export function useOrgAccess() {
  const { accessToken } = useAuth();

  // `version` sobe a cada mutação para que o useFetch veja chave nova e re-busque.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const { data, loading, error } = useFetch<OrgAccessState, OrgOverviewDto>(
    OVERVIEW_PATH,
    dtoToState,
    version,
  );
  const state = data ?? ESTADO_VAZIO;
  const { organizationId } = state;

  // ⚠️ MESMA chave de invalidação (`version`) que o overview, e isso não é
  // economia: revogar um convite muda a lista de pendentes E libera um assento.
  // Chaves separadas fariam o contador de assentos continuar mostrando o convite
  // que a pessoa acabou de revogar na tela ao lado.
  const { data: invitationsData, loading: invitationsLoading } = useFetch<
    PendingInvitation[],
    PendingInvitation[]
  >(INVITATIONS_PATH, (res) => res ?? [], version);
  const invitations = invitationsData ?? [];

  const invite = useCallback(
    async (items: InvitePayloadItem[]): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        const results = await apiFetch<InviteResultItem[]>(
          `${MEMBERS_PATH(organizationId)}/invite`,
          { method: 'POST', body: JSON.stringify({ members: items }), token: accessToken },
        );
        results.forEach((r) => {
          if (r.status === 'error') toast.error(`${r.email}: ${r.error ?? COPY.errors.generic}`);
          else if (r.status === 'duplicate') toast.error(`${r.email} já está na organização.`);
        });
        refresh();
      } catch (err) {
        // Lote recusado por inteiro (ex.: SEATS_LIMIT_EXCEEDED) chega como erro
        // HTTP, não como item — a mensagem do backend explica o limite.
        toast.error(mensagemDeNegocio(err, 'Não foi possível convidar. Tente novamente.'));
        refresh();
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  const changeRole = useCallback(
    async (memberId: string, role: string): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        await apiFetch(`${MEMBERS_PATH(organizationId)}/${encodeURIComponent(memberId)}/role`, {
          method: 'PATCH',
          body: JSON.stringify({ role }),
          token: accessToken,
        });
        refresh();
      } catch (err) {
        toast.error(mensagemDeNegocio(err, 'Não foi possível alterar a licença. Tente novamente.'));
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  const remove = useCallback(
    async (memberId: string): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        await apiFetch(`${MEMBERS_PATH(organizationId)}/${encodeURIComponent(memberId)}`, {
          method: 'DELETE',
          token: accessToken,
        });
        refresh();
      } catch (err) {
        toast.error(mensagemDeNegocio(err, 'Não foi possível remover o usuário. Tente novamente.'));
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  const resendInvitation = useCallback(
    async (invitationId: string): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        await apiFetch(`${INVITATION_ACTION_PATH(organizationId, invitationId)}/resend`, {
          method: 'POST',
          token: accessToken,
        });
        // O link anterior deixa de valer no instante do reenvio (o hash muda na
        // mesma linha) — por isso o toast afirma isso, em vez de só "enviado".
        toast.success('Convite reenviado. O link anterior deixou de valer.');
        refresh();
      } catch (err) {
        toast.error(mensagemDeNegocio(err, 'Não foi possível reenviar o convite. Tente novamente.'));
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  const revokeInvitation = useCallback(
    async (invitationId: string): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        await apiFetch(INVITATION_ACTION_PATH(organizationId, invitationId), {
          method: 'DELETE',
          token: accessToken,
        });
        toast.success('Convite revogado.');
        refresh();
      } catch (err) {
        toast.error(mensagemDeNegocio(err, 'Não foi possível revogar o convite. Tente novamente.'));
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  /**
   * Liga e desliga uma tool para um membro.
   *
   * A recusa do backend é mensagem de NEGÓCIO e passa intacta: ela diz o que
   * o admin precisa para agir. O `refresh()` no catch é o que desfaz o estado
   * otimista da lista.
   */
  const changeFeatureFlags = useCallback(
    async (memberId: string, flags: FeatureFlag[]): Promise<void> => {
      if (!accessToken || !organizationId) return;
      try {
        await apiFetch(MEMBER_FEATURE_FLAGS_PATH(memberId), {
          method: 'PATCH',
          body: JSON.stringify({ flags }),
          token: accessToken,
        });
        refresh();
      } catch (err) {
        toast.error(
          mensagemDeNegocio(err, 'Não foi possível alterar as permissões. Tente novamente.'),
        );
        refresh();
        throw err;
      }
    },
    [accessToken, organizationId, refresh],
  );

  return {
    organizationId,
    organizationStatus: state.organizationStatus,
    members: state.members,
    seatsUsed: state.seatsUsed,
    seatsLimit: state.seatsLimit,
    planName: state.planName,
    invitations,
    invitationsLoading,
    loading,
    error,
    refresh,
    invite,
    changeRole,
    remove,
    changeFeatureFlags,
    resendInvitation,
    revokeInvitation,
  };
}
