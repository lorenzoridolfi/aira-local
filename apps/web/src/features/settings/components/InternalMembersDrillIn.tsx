import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Button } from '@aira/ui/components/button';
import { Input } from '@aira/ui/components/input';
import { MembersList } from './MembersList';
import { OperationsPanel } from '@/features/tenants/components/OperationsPanel';
import { permissionsForVariant } from '@/features/settings/lib/members-permissions';
import {
  useInternalMembers,
  type InternalMembersRole,
} from '@/features/admin/hooks/use-internal-members';
import { useUpdateInternalMemberRole } from '@/features/admin/hooks/use-update-internal-member-role';
import { useDisableInternalMember } from '@/features/admin/hooks/use-disable-internal-member';
import { useAuth } from '@/providers/AuthProvider';
import { useTenantsContext } from '@/providers/TenantsProvider';
import type { Member } from '@/features/settings/types';
import { MOCK_INTERNAL_MEMBERS } from '@/mocks/settings-mock-data';

// Drill-in interno MJV (tela "Internos"). Diferente do ClienteMembersDrillIn,
// a busca + filtro de role + paginação rodam SERVER-SIDE via useInternalMembers
// (10 por página). O MembersList é reusado só pra apresentação das linhas
// (hideHeader): o header (busca/role/pager) vive aqui pra não mexer no
// comportamento client-side do MembersList compartilhado com a tela de cliente.

const SEARCH_DEBOUNCE_MS = 300;

// Filtros de role: 'todos' (sem filtro) + os dois aceitos pelo endpoint.
const ROLE_FILTERS: Array<{ value: InternalMembersRole | undefined; label: string }> = [
  { value: undefined, label: 'Todos' },
  { value: 'admin', label: 'Admins' },
  { value: 'member', label: 'Consultores' },
];

// Source/ações da equipe interna (mjv-team, sem 'Alterar role' — mjv-admin singleton §5.1).
const { source, actions } = permissionsForVariant('operational');

/**
 * O exemplo filtrado pelos MESMOS critérios que o endpoint aplicaria — busca em
 * nome/e-mail e o filtro de role. Sem isto, digitar na busca não faria nada e a
 * tela pareceria quebrada de outro jeito.
 *
 * O mapeamento `admin → mjv-admin` existe porque o filtro fala a linguagem do
 * endpoint (`appRole`) e o `Member` fala a da UI (role canônico kebab-case).
 */
function exemploFiltrado(busca: string, role: InternalMembersRole | undefined): Member[] {
  const q = busca.trim().toLowerCase();
  return MOCK_INTERNAL_MEMBERS.filter((m) => {
    if (role && m.role !== `mjv-${role}`) return false;
    if (!q) return true;
    return `${m.full_name} ${m.email}`.toLowerCase().includes(q);
  });
}

export function InternalMembersDrillIn() {
  const { members, total, page, setPage, setSearch, role, setRole, limit, loading, error } =
    useInternalMembers().useData();

  const { mutate: updateRole } = useUpdateInternalMemberRole();
  const { disable: disableMember, enable: enableMember } = useDisableInternalMember();
  const { user } = useAuth();
  const { customerMutationCount } = useTenantsContext();

  const [loadingMemberId, setLoadingMemberId] = useState<string | null>(null);
  const [auditRefreshKey, setAuditRefreshKey] = useState(0);

  useEffect(() => {
    if (customerMutationCount === 0) return;
    setAuditRefreshKey((k) => k + 1);
  }, [customerMutationCount]);

  // Busca local (input controlado) → debounce → setSearch do hook (server-side).
  // setSearch/setPage são setters de useState (estáveis), seguros como deps.
  const [searchInput, setSearchInput] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  /* Sem rota (`GET /app/admin/members/internals` responde 404 no gateway), a
     lista cai no exemplo em vez de "Nenhum usuário encontrado." — que dizia que
     não HÁ interno, não que a busca falhou. A tela avisa que é exemplo logo
     abaixo do cabeçalho; quando a rota existir, o fallback some sozinho. */
  const semRota = Boolean(error) && !loading;
  const exemplo = useMemo(
    () => (semRota ? exemploFiltrado(searchInput, role) : []),
    [semRota, searchInput, role],
  );
  const linhas = semRota ? exemplo : members;

  const totalPages = Math.max(1, Math.ceil((semRota ? exemplo.length : total) / limit));
  const canPrev = page > 1;
  const canNext = page < totalPages;

  const handleRole = (next: InternalMembersRole | undefined) => {
    setRole(next);
    setPage(1);
  };

  const handleChangeRole = async (memberId: string, role: string) => {
    await updateRole(memberId, role as 'mjv-admin' | 'mjv-member', user?.name ?? undefined);
    setAuditRefreshKey((k) => k + 1);
  };

  const handleDeactivate = async (memberId: string) => {
    await disableMember(memberId);
    setAuditRefreshKey((k) => k + 1);
  };

  const handleReactivate = async (memberId: string) => {
    await enableMember(memberId);
    setAuditRefreshKey((k) => k + 1);
  };

  const handleToggleRole = async (memberId: string, currentRole: Member['role']) => {
    const nextRole: 'mjv-admin' | 'mjv-member' =
      currentRole === 'mjv-admin' ? 'mjv-member' : 'mjv-admin';
    setLoadingMemberId(memberId);
    try {
      await updateRole(memberId, nextRole, user?.name ?? undefined);
      setAuditRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error('Não foi possível alterar a role');
      throw err;
    } finally {
      setLoadingMemberId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="pt-6 flex flex-col gap-4">
        {/* Header server-side: busca + filtro de role */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative min-w-[180px] max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar usuário..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pl-9 bg-transparent h-8"
              aria-label="Buscar usuário"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {ROLE_FILTERS.map((f) => (
              <Button
                key={f.label}
                type="button"
                size="xs"
                variant={role === f.value ? 'default' : 'ghost'}
                aria-pressed={role === f.value}
                onClick={() => handleRole(f.value)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </div>

        {semRota && (
          <p className="text-xs text-muted-foreground">
            Dados de exemplo · a lista de internos ainda não responde.
          </p>
        )}

        <MembersList
          source={source}
          actions={actions}
          members={linhas}
          hideHeader
          hideSeatsCap
          onChangeRole={handleChangeRole}
          onToggleRole={handleToggleRole}
          roleToggleLoading={loadingMemberId}
          onDeactivate={handleDeactivate}
          onReactivate={handleReactivate}
        />

        {/* Pager 10/página */}
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <span>
            Página {page} de {totalPages}
          </span>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label="Página anterior"
            disabled={!canPrev}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft className="size-4" />
            Anterior
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-label="Próxima página"
            disabled={!canNext}
            onClick={() => setPage(page + 1)}
          >
            Próxima
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      {/* Operacional interno: Consumo + Auditoria (sem Cobrança, sem seção
          "Equipe MJV nesse cliente" — a própria lista já é a equipe).
          `internalUsage`: Consumo busca do endpoint real (GET /admin/internals/usage).
          `internalAudit`: Auditoria busca do endpoint real (GET /admin/internals/audit-events). */}
      <OperationsPanel hideBilling internalAudit auditRefreshKey={auditRefreshKey} />
    </div>
  );
}
