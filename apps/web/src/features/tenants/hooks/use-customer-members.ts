import { useState, useCallback } from 'react';
import { toast } from 'sonner';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import type { Member, PendingInvitation } from '@/features/settings/types';
import useFetch from '@/hooks/use-fetch';

interface CustomerMemberDto {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  appRole: string;
  status: 'active' | 'pending' | 'disabled' | 'removed';
  keycloakId: string | null;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
  featureFlags?: Array<{ name: string; enable: boolean }> | null;
}

interface InvitePayloadItem {
  email: string;
  role?: string;
}

interface InviteResultItem {
  email: string;
  // `provisioned_pending` saiu do contrato: o convite MJV sem cadastro criava a conta
  // no Keycloak e adiava o vínculo para o primeiro login. Hoje a api-app cria o usuário
  // e o vínculo sai na hora, devolvendo `assigned`.
  //
  // `'invited'` é o status novo do ramo de CLIENTE: o convite foi criado e o
  // e-mail com o link de aceite saiu — ninguém virou usuário ainda. `'created'`
  // segue declarado porque descrevia o comportamento anterior e some do ar só
  // quando todo ambiente tiver a versão nova do api-app.
  status: 'invited' | 'created' | 'duplicate' | 'error' | 'assigned' | 'already_assigned';
  error?: string;
  warning?: string;
}

function customerMemberDtoToMember(dto: CustomerMemberDto): Member {
  return {
    id: dto.id,
    full_name: dto.name,
    email: dto.email,
    role: dto.appRole as Member['role'],
    status: dto.status === 'disabled' ? 'inactive' : 'active',
    last_access_at: null,
    feature_flags: dto.featureFlags ?? null,
  };
}

const MEMBERS_PATH = (customerId: string) =>
  `/app/admin/customers/${encodeURIComponent(customerId)}/members`;

const INVITATIONS_PATH = (customerId: string) =>
  `/app/admin/customers/${encodeURIComponent(customerId)}/invitations`;

export function useCustomerMembers(
  customerId: string | undefined,
  externalRefresh?: number,
  // Avisa o dono da tela que a lista mudou. Necessário porque o drill-in exibe os
  // membros vindos do `overview` (que traz `last_access_at`), não os desta lista:
  // sem esse sinal, o re-fetch abaixo acontece e é descartado na renderização.
  // A referência precisa ser estável (useCallback com deps vazias no chamador).
  onMutated?: () => void,
) {
  const { accessToken } = useAuth();

  // version sobe a cada mutação para que useFetch detecte chave nova e re-busque.
  const [version, setVersion] = useState(0);
  const invalidate = useCallback(() => {
    setVersion((v) => v + 1);
    onMutated?.();
  }, [onMutated]);

  const url = customerId ? MEMBERS_PATH(customerId) : null;
  // externalRefresh permite que um gatilho externo (ex.: customerMutationCount
  // após cascata de tools_enabled → feature_flags) force re-fetch da lista.
  const { data, loading } = useFetch<Member[], CustomerMemberDto[]>(
    url,
    (res) => res.map(customerMemberDtoToMember),
    version + (externalRefresh ?? 0),
  );
  const members = data ?? [];

  // ⚠️ MESMA chave de invalidação da lista de membros: revogar um convite muda
  // os pendentes E libera um assento, e o contador de assentos do drill-in sai
  // do overview, que o `onMutated` também revalida. Chaves separadas deixariam
  // um dos dois números velho na tela.
  const { data: invitationsData, loading: invitationsLoading } = useFetch<
    PendingInvitation[],
    PendingInvitation[]
  >(
    customerId ? INVITATIONS_PATH(customerId) : null,
    (res) => res ?? [],
    version + (externalRefresh ?? 0),
  );
  const invitations = invitationsData ?? [];

  const invite = useCallback(
    async (items: InvitePayloadItem[]): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        const results = await apiFetch<InviteResultItem[]>(
          `${MEMBERS_PATH(customerId)}/invite`,
          {
            method: 'POST',
            body: JSON.stringify({ members: items }),
            token: accessToken,
          },
        );
        results.forEach((r) => {
          if (r.status === 'error') {
            toast.error(`${r.email}: ${r.error ?? 'Erro ao convidar'}`);
          } else if (r.status === 'assigned') {
            toast.success(`${r.email} vinculado ao cliente com sucesso.`);
          } else if (r.status === 'already_assigned') {
            toast.error(`${r.email} já está vinculado a este cliente e não pode ser associado novamente.`);
          }
        });
        invalidate();
      } catch (err) {
        if (err instanceof ApiError) {
          try {
            const errors = JSON.parse(err.message) as InviteResultItem[];
            errors.forEach((r) => {
              if (r.status === 'error') {
                toast.error(`${r.email}: ${r.error ?? 'Erro ao convidar'}`);
              } else if (r.status === 'assigned') {
                toast.success(`${r.email} vinculado ao cliente com sucesso.`);
              } else if (r.status === 'already_assigned') {
                toast.error(`${r.email} já está vinculado a este cliente e não pode ser associado novamente.`);
              }
            });
          } catch {
            toast.error('Erro ao convidar membro');
          }
          invalidate();
          throw err;
        }
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const updateRole = useCallback(
    async (memberId: string, role: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MEMBERS_PATH(customerId)}/${encodeURIComponent(memberId)}/role`,
          {
            method: 'PATCH',
            body: JSON.stringify({ role }),
            token: accessToken,
          },
        );
        invalidate();
      } catch (err) {
        toast.error('Não foi possível alterar a role do membro');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const remove = useCallback(
    async (memberId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MEMBERS_PATH(customerId)}/${encodeURIComponent(memberId)}`,
          { method: 'DELETE', token: accessToken },
        );
        invalidate();
      } catch (err) {
        toast.error('Não foi possível remover o membro');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const disable = useCallback(
    async (memberId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MEMBERS_PATH(customerId)}/${encodeURIComponent(memberId)}/disable`,
          { method: 'PATCH', token: accessToken },
        );
        invalidate();
      } catch (err) {
        toast.error('Não foi possível desabilitar o membro');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const enable = useCallback(
    async (memberId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MEMBERS_PATH(customerId)}/${encodeURIComponent(memberId)}/enable`,
          { method: 'PATCH', token: accessToken },
        );
        invalidate();
      } catch (err) {
        toast.error('Não foi possível reativar o membro');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const updateFeatureFlags = useCallback(
    async (memberId: string, flags: Array<{ name: string; enable: boolean }>): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MEMBERS_PATH(customerId)}/${encodeURIComponent(memberId)}/feature-flags`,
          {
            method: 'PATCH',
            body: JSON.stringify({ flags }),
            token: accessToken,
          },
        );
        invalidate();
      } catch (err) {
        toast.error('Não foi possível atualizar as feature flags');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const resendInvitation = useCallback(
    async (invitationId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${INVITATIONS_PATH(customerId)}/${encodeURIComponent(invitationId)}/resend`,
          { method: 'POST', token: accessToken },
        );
        // O reenvio rotaciona o token na mesma linha: o link anterior morre na
        // hora. Dizer só "enviado" faria quem administra supor que os dois valem.
        toast.success('Convite reenviado. O link anterior deixou de valer.');
        invalidate();
      } catch (err) {
        toast.error('Não foi possível reenviar o convite');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  const revokeInvitation = useCallback(
    async (invitationId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(`${INVITATIONS_PATH(customerId)}/${encodeURIComponent(invitationId)}`, {
          method: 'DELETE',
          token: accessToken,
        });
        toast.success('Convite revogado.');
        invalidate();
      } catch (err) {
        toast.error('Não foi possível revogar o convite');
        throw err;
      }
    },
    [accessToken, customerId, invalidate],
  );

  return {
    members,
    loading,
    invitations,
    invitationsLoading,
    invite,
    updateRole,
    remove,
    disable,
    enable,
    updateFeatureFlags,
    resendInvitation,
    revokeInvitation,
  };
}
