// Mock de endpoints HTTP para desenvolvimento local SEM backend.
// Consultado pelo apiFetch quando VITE_USE_MOCKS=1 (.env.local). Inerte em
// produção (gated por USE_MOCKS, que exige IS_DEV). Endpoints NÃO registrados
// aqui caem na chamada real — não quebra o backend.
import { MOCK_WORKSPACES, MOCK_MJV_SPACES } from '@/mocks';
import type { Workspace, WorkspaceApiItem } from '@/features/workspaces/types';
import type { AtributosResponse } from '@/features/synthetic-users/services/personas-api';

interface MockContext {
  params: Record<string, string>;
  body: Record<string, unknown> | undefined;
}

interface MockHandler {
  method: string;
  /** Casa o pathname (sem query) e devolve params, ou null se não casar. */
  match: (pathname: string) => Record<string, string> | null;
  resolve: (ctx: MockContext) => unknown;
}

const exact = (p: string) => (pathname: string) => (pathname === p ? {} : null);
const oneParam = (prefix: string, name: string) => (pathname: string) => {
  if (!pathname.startsWith(prefix + '/')) return null;
  const rest = pathname.slice(prefix.length + 1);
  if (!rest || rest.includes('/')) return null;
  return { [name]: rest };
};

function toApiItem(w: Workspace): WorkspaceApiItem {
  return {
    id: w.id,
    tenantIds: w.tenantIds ?? [],
    allClients: w.allClients ?? false,
    name: w.name,
    icon: w.icon ?? null,
    color: w.color ?? null,
    context: w.custom_instructions ?? null,
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

// Store mutável em memória (vive enquanto a aba estiver aberta) pra PUT/DELETE
// persistirem localmente. Seed = espaços + produtos MJV.
let workspaceStore: WorkspaceApiItem[] = [...MOCK_WORKSPACES, ...MOCK_MJV_SPACES].map(toApiItem);

// Clientes (CustomerDto[] — shape do /admin/customers). Ids casam com os
// tenantIds dos MOCK_WORKSPACES pra dar pra ver o drill-in por cliente.
const customers = [
  { id: 'tenant-itau', name: 'Itaú', slug: 'itau', status: 'active', planId: null, disabledAt: null, createdAt: '2026-01-15T10:00:00.000Z', updatedAt: '2026-04-01T10:00:00.000Z', memberCount: 2, seatsLimit: 10 },
  { id: 'tenant-bradesco', name: 'Bradesco', slug: 'bradesco', status: 'active', planId: null, disabledAt: null, createdAt: '2026-02-03T14:30:00.000Z', updatedAt: '2026-04-01T10:00:00.000Z', memberCount: 8, seatsLimit: 15 },
  { id: 'tenant-vibra', name: 'Vibra', slug: 'vibra', status: 'active', planId: null, disabledAt: null, createdAt: '2026-02-20T09:00:00.000Z', updatedAt: '2026-04-01T10:00:00.000Z', memberCount: 5, seatsLimit: 12 },
];

/** Quanto o gerar-atributos mockado demora: o bastante para ver o carregando do briefing. */
const GERAR_ATRIBUTOS_MS = 2_500;

/**
 * Resposta de `POST /personas/gerar-atributos` (Fase 1 do v3). Os ids seguem os que o
 * `mapAtributosToChips` reconhece: faixa etária e renda viram faixa, `comportamentais`
 * vira bloco comportamental e os quatro B2B só vêm quando o público é B2B.
 */
async function gerarAtributos(body: Record<string, unknown> | undefined): Promise<AtributosResponse> {
  await new Promise((resolve) => setTimeout(resolve, GERAR_ATRIBUTOS_MS));
  const b2b = body?.tipo_publico === 'B2B';
  const categorias: AtributosResponse['categorias'] = [
    {
      id: 'demograficos',
      nome: 'Demográficos',
      atributos: [
        { id: 'faixa_etaria', nome: 'Idade Mínima/Máxima', tags: ['25 a 34 anos (38%)', '35 a 44 anos (41%)', '45 a 54 anos (21%)'] },
        { id: 'genero', nome: 'Gênero', tags: ['Feminino (54%)', 'Masculino (46%)'] },
        { id: 'localizacao', nome: 'Localização', tags: ['São Paulo', 'Rio de Janeiro', 'Recife'] },
        { id: 'ocupacao', nome: 'Ocupação', tags: ['Analista de sistemas', 'Professora', 'Comerciante'] },
        { id: 'escolaridade', nome: 'Escolaridade', tags: ['Ensino médio completo (25%)', 'Superior completo (50%)', 'Pós-graduação ou especialização (25%)'] },
        { id: 'estado_civil', nome: 'Estado Civil', tags: ['Casado(a) ou em união estável (48%)', 'Solteiro(a) (40%)', 'Divorciado(a) (12%)'] },
        { id: 'classe_social', nome: 'Classe Social', tags: ['B1 (34%)', 'B2 (28%)', 'C1 (38%)'] },
        { id: 'renda_familiar', nome: 'Renda Familiar', tags: ['Até R$ 3,5 mil (21%)', 'R$ 3,5 mil a R$ 7,9 mil (42%)', 'Acima de R$ 7,9 mil (37%)'] },
      ],
    },
    {
      id: 'comportamentais',
      nome: 'Comportamentais',
      atributos: [
        { id: 'canal_preferido', nome: 'Canal preferido', tags: ['App', 'WhatsApp', 'Loja física'] },
        { id: 'relacao_com_tecnologia', nome: 'Relação com tecnologia', tags: ['Adota cedo', 'Pragmática', 'Resistente'] },
        { id: 'motivacao_principal', nome: 'Motivação principal', tags: ['Economizar tempo'] },
        { id: 'principal_frustracao', nome: 'Principal frustração', tags: ['Atendimento que não resolve na primeira vez'] },
      ],
    },
  ];
  if (b2b) {
    categorias.push({
      id: 'profissionais',
      nome: 'Profissionais',
      atributos: [
        { id: 'setor_atividade', nome: 'Setor de atividade', tags: ['Varejo', 'Serviços financeiros', 'Indústria'] },
        { id: 'porte_empresa', nome: 'Porte da empresa', tags: ['Média', 'Grande'] },
        { id: 'cargo', nome: 'Cargo', tags: ['Gerente', 'Diretor'] },
        { id: 'autoridade_decisao', nome: 'Autoridade de decisão', tags: ['Influencia', 'Decide'] },
      ],
    });
  }
  return {
    tipo_publico: b2b ? 'B2B' : 'B2C',
    nome_grupo: String(body?.nome_grupo ?? 'Grupo mockado'),
    resumo_grupo: String(body?.perfil_personas ?? ''),
    resumo_contexto_produto: String(body?.contexto_produto ?? ''),
    categorias,
  };
}

const handlers: MockHandler[] = [
  {
    method: 'GET',
    match: exact('/app/workspaces'),
    resolve: () => ({ data: workspaceStore, total: workspaceStore.length }),
  },
  {
    method: 'GET',
    match: exact('/app/admin/customers'),
    resolve: () => customers,
  },
  {
    method: 'PUT',
    match: oneParam('/app/workspaces', 'id'),
    resolve: ({ params, body }) => {
      const ws = workspaceStore.find((w) => w.id === params.id);
      if (!ws || !body) return null;
      if (typeof body.name === 'string') ws.name = body.name;
      if (body.icon !== undefined) ws.icon = body.icon as string | null;
      if (body.color !== undefined) ws.color = body.color as string | null;
      if (body.context !== undefined) ws.context = body.context as string | null;
      if (Array.isArray(body.tenantIds)) ws.tenantIds = body.tenantIds as string[];
      if (typeof body.allClients === 'boolean') ws.allClients = body.allClients;
      return ws;
    },
  },
  {
    method: 'DELETE',
    match: oneParam('/app/workspaces', 'id'),
    resolve: ({ params }) => {
      workspaceStore = workspaceStore.filter((w) => w.id !== params.id);
      return undefined;
    },
  },
  {
    method: 'POST',
    match: exact('/personas/gerar-atributos'),
    resolve: ({ body }) => gerarAtributos(body),
  },
];

/** Retorna `{ data }` se houver mock pra a requisição; senão `null` (cai no fetch real). */
export function resolveMock(
  path: string,
  method: string,
  body?: Record<string, unknown>,
): { data: unknown } | null {
  const pathname = path.split('?')[0];
  for (const h of handlers) {
    if (h.method !== method) continue;
    const params = h.match(pathname);
    if (params) return { data: h.resolve({ params, body }) };
  }
  return null;
}
