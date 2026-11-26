import { useCallback } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { Member } from '@/features/settings/types';
import useFetch from '@/hooks/use-fetch';

interface MjvAssignmentDto {
  id: string;
  mjvUserId: string;
  customerId: string;
  assignedAt: string;
  featureFlags?: Array<{ name: string; enable: boolean }> | null;
  mjvUser: {
    id: string;
    email: string;
    name: string;
    appRole: string;
    createdAt: string;
  };
}

function assignmentDtoToMember(dto: MjvAssignmentDto): Member {
  return {
    id: dto.mjvUser.id,
    full_name: dto.mjvUser.name,
    email: dto.mjvUser.email,
    role: dto.mjvUser.appRole as Member['role'],
    status: 'active',
    last_access_at: null,
    feature_flags: dto.featureFlags ?? null,
  };
}

const MJV_MEMBERS_PATH = (customerId: string) =>
  `/app/admin/customers/${encodeURIComponent(customerId)}/mjv-members`;

export function useMjvAssignments(customerId: string | undefined, version?: number): {
  useData(): MockResourceState<Member[]>;
  updateFeatureFlags(mjvUserId: string, flags: Array<{ name: string; enable: boolean }>): Promise<void>;
  removeFromCustomer(mjvUserId: string): Promise<void>;
} {
  const { accessToken } = useAuth();
  const url = customerId ? MJV_MEMBERS_PATH(customerId) : null;

  const useData = () =>
    useFetch<Member[], MjvAssignmentDto[]>(url, (res) => res.map(assignmentDtoToMember), version);

  const updateFeatureFlags = useCallback(
    async (mjvUserId: string, flags: Array<{ name: string; enable: boolean }>): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(
          `${MJV_MEMBERS_PATH(customerId)}/${encodeURIComponent(mjvUserId)}/feature-flags`,
          {
            method: 'PATCH',
            body: JSON.stringify({ flags }),
            token: accessToken,
          },
        );
      } catch (err) {
        toast.error('Não foi possível atualizar as feature flags');
        throw err;
      }
    },
    [accessToken, customerId],
  );

  // Desfaz só a alocação a este cliente — o usuário MJV segue nos demais.
  const removeFromCustomer = useCallback(
    async (mjvUserId: string): Promise<void> => {
      if (!accessToken || !customerId) return;
      try {
        await apiFetch(`${MJV_MEMBERS_PATH(customerId)}/${encodeURIComponent(mjvUserId)}`, {
          method: 'DELETE',
          token: accessToken,
        });
      } catch (err) {
        toast.error('Não foi possível remover o consultor do cliente');
        throw err;
      }
    },
    [accessToken, customerId],
  );

  return { useData, updateFeatureFlags, removeFromCustomer };
}
