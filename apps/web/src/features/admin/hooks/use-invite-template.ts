import { useCallback, useState } from 'react';
import type { InviteTemplate } from '@/types/invite-template';
import { DEFAULT_TEMPLATE } from '@/features/admin/lib/template-defaults';

// v5: todos os campos (greeting, title, body, cta_label) viraram variantes admin/user.
const STORAGE_KEY = 'aira:invite-template:v5';

function readFromStorage(): InviteTemplate {
  if (typeof window === 'undefined') return DEFAULT_TEMPLATE;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return DEFAULT_TEMPLATE;
  try {
    const parsed = JSON.parse(raw) as Partial<InviteTemplate>;
    return { ...DEFAULT_TEMPLATE, ...parsed };
  } catch {
    return DEFAULT_TEMPLATE;
  }
}

export function useInviteTemplate() {
  const [template, setTemplate] = useState<InviteTemplate>(() => readFromStorage());

  const save = useCallback((next: InviteTemplate) => {
    setTemplate(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  }, []);

  const reset = useCallback(() => {
    setTemplate(DEFAULT_TEMPLATE);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  return { template, save, reset };
}
