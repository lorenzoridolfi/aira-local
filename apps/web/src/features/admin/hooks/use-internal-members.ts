import { useState } from 'react';
import { toast } from 'sonner';
import type { Member } from '@/features/settings/types';
import useFilteredFetch from '@/hooks/use-filtered-fetch';

// Lista da equipe interna MJV (tela Internos). Consome o endpoint real paginado
// `GET /app/admin/members/internals?page=&limit=&search=&role=` e devolve o envelope
// `{ data, total, page, limit }`. O backend responde em camelCase (convenção Nest);
// a UI consome `Member` em snake_case — o mapeamento acontece na borda.

const INTERNAL_MEMBERS_PATH = '/app/admin/members/internals';

/** Pedido: 10 em 10. */
const LIMIT = 10;

/** Filtro de role aceito pelo endpoint (subconjunto da role completa). */
export type InternalMembersRole = 'admin' | 'member';

interface InternalMemberDto {
  id: string;
  email: string;
  name: string;
  appRole: string;
  status: string;
  createdAt: string;
  lastAccessAt: string | null;
}

function internalMemberDtoToMember(dto: InternalMemberDto): Member {
  return {
    id: dto.id,
    full_name: dto.name,
    email: dto.email,
    role: dto.appRole as Member['role'],
    status: dto.status === 'active' ? 'active' : 'inactive',
    last_access_at: dto.lastAccessAt ?? null,
  };
}

export function useInternalMembers() {
  const useData = () => {
    // Estado de filtros gerenciado no hook (consumidor controla page/search/role).
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [role, setRole] = useState<InternalMembersRole | undefined>(undefined);

    const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
    if (search) params.set('search', search);
    if (role) params.set('role', role);

    // Delega o fetch ao primitivo da família filtrada — mesmo padrão do
    // `useAdminDashboard` sobre o `useFetch`. `onError` dá o toast (ação do usuário).
    const { data: members, total, loading, error } = useFilteredFetch<Member, InternalMemberDto>(
      `${INTERNAL_MEMBERS_PATH}?${params.toString()}`,
      internalMemberDtoToMember,
      { onError: () => toast.error('Não foi possível carregar os internos') },
    );

    return { members, total, page, setPage, search, setSearch, role, setRole, loading, error, limit: LIMIT };
  };

  return { useData };
}
