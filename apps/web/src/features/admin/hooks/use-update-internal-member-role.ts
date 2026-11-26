import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

export type InternalMemberRole = 'mjv-admin' | 'mjv-member';

export function useUpdateInternalMemberRole() {
  const { accessToken } = useAuth();
  const [loading, setLoading] = useState(false);

  async function mutate(memberId: string, role: InternalMemberRole, actorName?: string): Promise<void> {
    setLoading(true);
    try {
      await apiFetch<unknown>(`/app/admin/members/internals/${memberId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role, actorName }),
        token: accessToken,
      });
    } finally {
      setLoading(false);
    }
  }

  return { mutate, loading };
}
