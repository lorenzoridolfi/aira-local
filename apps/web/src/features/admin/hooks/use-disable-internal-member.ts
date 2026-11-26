import { useState } from 'react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';

export function useDisableInternalMember() {
  const { accessToken } = useAuth();
  const [loading, setLoading] = useState(false);

  async function disable(memberId: string): Promise<void> {
    setLoading(true);
    try {
      await apiFetch<unknown>(`/app/admin/members/internals/${memberId}/disable`, {
        method: 'PATCH',
        token: accessToken,
      });
    } finally {
      setLoading(false);
    }
  }

  async function enable(memberId: string): Promise<void> {
    setLoading(true);
    try {
      await apiFetch<unknown>(`/app/admin/members/internals/${memberId}/enable`, {
        method: 'PATCH',
        token: accessToken,
      });
    } finally {
      setLoading(false);
    }
  }

  return { disable, enable, loading };
}
