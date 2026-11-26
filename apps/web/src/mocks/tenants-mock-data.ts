// @mock — remove when real API is connected
import type { Tenant } from '@/features/tenants/types';

export const MOCK_TENANTS: Tenant[] = [
  {
    id: 'tenant-itau',
    name: 'Itaú',
    slug: 'itau',
    status: 'ativo',
    member_count: 2,
    workspace_count: 4,
    seats_limit: 10,
    firstAdminName: 'Ana Costa',
    firstAdminEmail: 'ana.costa@itau.com.br',
    created_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: 'tenant-bradesco',
    name: 'Bradesco',
    slug: 'bradesco',
    status: 'ativo',
    member_count: 8,
    workspace_count: 2,
    seats_limit: 15,
    firstAdminName: 'Roberto Mendes',
    firstAdminEmail: 'roberto.mendes@bradesco.com.br',
    created_at: '2026-02-03T14:30:00.000Z',
  },
  {
    id: 'tenant-vibra',
    name: 'Vibra',
    slug: 'vibra',
    status: 'trial',
    member_count: 5,
    workspace_count: 3,
    seats_limit: 10,
    firstAdminName: 'Patrícia Lopes',
    firstAdminEmail: 'patricia.lopes@vibra.com.br',
    created_at: '2026-03-20T09:15:00.000Z',
  },
  {
    id: 'tenant-mundo-livre',
    name: 'Mundo Livre',
    slug: 'mundo-livre',
    status: 'pausado',
    paused_reason: 'inadimplencia',
    member_count: 2,
    workspace_count: 1,
    seats_limit: 10,
    firstAdminName: 'Fernando Castro',
    firstAdminEmail: 'fernando.castro@mundolivre.com.br',
    created_at: '2026-01-08T16:45:00.000Z',
  },
];

// Pseudo-tenant "MJV (interno)" — reusa o drill-in de tenant pra exibir
// gestão da equipe MJV. id='mjv' escopa filtros dos painéis filhos
// (members, storage, tokens, tools) sem virar um tenant de verdade.
// Sem `avatar_url`: a identidade visual MJV é o `<MjvLogo>` SVG inline,
// renderizado nos slots onde os tenants reais teriam o avatar.
export const MJV_INTERNAL_TENANT: Tenant = {
  id: 'mjv',
  name: 'Internos',
  slug: 'mjv',
  status: 'ativo',
  member_count: 0,
  workspace_count: 0,
  seats_limit: 999,
  created_at: '2024-01-01T00:00:00.000Z',
};
