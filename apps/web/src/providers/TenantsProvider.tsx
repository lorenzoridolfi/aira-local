import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth, useIsMJV } from '@/providers/AuthProvider';
import type { Tenant, CreateTenantInput, TenantUpdate, TenantToolsEnabled, TenantCapacityLimits } from '@/features/tenants/types';
import { MJV_INTERNAL_TENANT } from '@/mocks/tenants-mock-data';

interface CustomerDto {
  id: string;
  name: string;
  slug: string;
  status: 'trial' | 'active' | 'disabled';
  planId: string | null;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
  memberCount?: number;
  seatsLimit?: number | null;
  legalName?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  contactEmail?: string | null;
  phone?: string | null;
  website?: string | null;
  address?: Tenant['address'] | null;
  firstAdminName?: string | null;
  firstAdminEmail?: string | null;
  toolsEnabled?: TenantToolsEnabled | null;
  capacityLimits?: TenantCapacityLimits | null;
}

function customerDtoToTenant(dto: CustomerDto): Tenant {
  const statusMap: Record<CustomerDto['status'], Tenant['status']> = {
    active: 'ativo',
    trial: 'trial',
    disabled: 'pausado',
  };
  return {
    id: dto.id,
    name: dto.name,
    slug: dto.slug,
    status: statusMap[dto.status],
    plan_id: (dto.planId as Tenant['plan_id']) ?? undefined,
    member_count: dto.memberCount ?? 0,
    workspace_count: 0,
    seats_limit: dto.seatsLimit ?? 10,
    created_at: dto.createdAt,
    legal_name: dto.legalName ?? undefined,
    trade_name: dto.tradeName ?? undefined,
    cnpj: dto.cnpj ?? undefined,
    email: dto.contactEmail ?? undefined,
    phone: dto.phone ?? undefined,
    website: dto.website ?? undefined,
    address: dto.address ?? undefined,
    firstAdminName: dto.firstAdminName ?? undefined,
    firstAdminEmail: dto.firstAdminEmail ?? undefined,
    tools_enabled: dto.toolsEnabled ?? undefined,
    capacity_limits: dto.capacityLimits ?? undefined,
  };
}

interface TenantsContextValue {
  tenants: Tenant[];
  internalTenant: Tenant;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  create: (input: CreateTenantInput) => Promise<Tenant>;
  update: (id: string, patch: TenantUpdate) => Promise<Tenant | null>;
  customerMutationCount: number;
}

const TenantsContext = createContext<TenantsContextValue | null>(null);

/**
 * O plano do cliente tem endpoint PRÓPRIO (`POST /admin/customers/:id/plan`):
 * nem o `POST` de criação nem o `PATCH` de dados o aceitam. Até 24/09/2026
 * ninguém no front o chamava, então trocar o plano no modal só mudava o estado
 * local — a tela mostrava o plano novo e o banco seguia no antigo. Trocar o
 * plano não mexe nas tools do cliente (spec `ferramentas-so-no-tenant`, FT-08).
 */
/** Os campos que a atribuição de plano muda — e só eles. */
function planoDaResposta(dto: CustomerDto): Pick<Tenant, 'plan_id' | 'status'> {
  const tenant = customerDtoToTenant(dto);
  return { plan_id: tenant.plan_id, status: tenant.status };
}

function atribuirPlano(id: string, planId: string, token: string | null) {
  return apiFetch<CustomerDto>(`/app/admin/customers/${encodeURIComponent(id)}/plan`, {
    method: 'POST',
    body: JSON.stringify({ planId }),
    token,
  });
}

export function TenantsProvider({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  /* `GET /admin/customers` é a lista GLOBAL de clientes e o backend a restringe a
     `mjv-admin`/`mjv-member` (CustomersController, @Roles por método). Este
     provider é montado na RAIZ do App.tsx, sem gate — então, sem a checagem
     abaixo, ele disparava a chamada para todo usuário logado e todo perfil
     não-MJV (customer-admin, customer-member, ou qualquer app_role fora da
     lista) tomava 403 e via o toast "Não foi possível carregar os clientes" a
     cada boot. A lista não tem uso nessas contas: quem a consome é o
     TenantSwitcher e as telas de admin, ambos exclusivos de MJV.

     ⚠️ O gate é de RUÍDO, não de segurança — quem autoriza é o RolesGuard do
     backend. Não afrouxe o `@Roles` de lá para "resolver" um 403 daqui. */
  const isMjv = useIsMJV();
  const [customers, setCustomers] = useState<Tenant[]>([]);
  // Sem carga a fazer em conta não-MJV: nasce resolvido, não "carregando".
  const [loading, setLoading] = useState(isMjv);
  const [error, setError] = useState<string | null>(null);
  const [customerMutationCount, setCustomerMutationCount] = useState(0);

  const refresh = useCallback(async () => {
    if (!accessToken || !isMjv) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CustomerDto[]>('/app/admin/customers', {
        token: accessToken,
      });
      setCustomers(data.map(customerDtoToTenant));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido';
      setError(message);
      toast.error('Não foi possível carregar os clientes', {
        description: 'Tente recarregar a página.',
      });
    } finally {
      setLoading(false);
    }
  }, [accessToken, isMjv]);

  useEffect(() => {
    refresh().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Erro desconhecido');
    });
  }, [refresh]);

  const create = useCallback(
    async (input: CreateTenantInput): Promise<Tenant> => {
      try {
        const result = await apiFetch<{ id: string; slug: string }>(
          '/app/admin/customers',
          {
            method: 'POST',
            body: JSON.stringify({
              name: input.name,
              firstAdminName: input.first_admin_name,
              firstAdminEmail: input.first_admin_email,
              sendWelcomeEmail: input.send_welcome_email,
            }),
            token: accessToken,
          },
        );
        const novo: Tenant = {
          id: result.id,
          name: input.name,
          slug: result.slug,
          status: input.is_trial ? 'trial' : 'ativo',
          plan_id: input.plan_id,
          member_count: 1,
          workspace_count: 0,
          seats_limit: input.seats_limit,
          legal_name: input.legal_name,
          trade_name: input.trade_name,
          cnpj: input.cnpj,
          email: input.email,
          phone: input.phone,
          website: input.website,
          address: input.address,
          firstAdminName: input.first_admin_name,
          firstAdminEmail: input.first_admin_email,
          created_at: new Date().toISOString(),
        };
        // O cliente já existe a esta altura: falhar a atribuição do plano não
        // pode desfazer a criação. Sem plano ele fica sem tool nenhuma (spec
        // `sidebar-menus-pelo-plano`, D-1), então o aviso diz o que fazer.
        //
        // ⚠️ Trial fica de fora: o `assignPlan` do domínio põe o cliente em
        // `active`, e atribuir aqui encerraria o trial que acabou de começar.
        if (input.plan_id && !input.is_trial) {
          try {
            // Só o que é do plano: o POST de criação não grava os dados
            // cadastrais, e copiar o DTO inteiro os apagaria da lista.
            Object.assign(novo, planoDaResposta(await atribuirPlano(result.id, input.plan_id, accessToken)));
          } catch {
            novo.plan_id = undefined;
            toast.warning('Cliente criado sem plano', {
              description: 'Não foi possível atribuir o plano. Edite o cliente e selecione o plano de novo.',
            });
          }
        }
        setCustomers((prev) => [...prev, novo]);
        setCustomerMutationCount((c) => c + 1);
        if (input.send_welcome_email) {
          toast.success('Cliente criado', {
            description: `Convite enviado para ${input.first_admin_email}.`,
          });
        } else {
          toast.success('Cliente criado', {
            description: 'Convite não foi enviado (toggle desligado).',
          });
        }
        return novo;
      } catch (err) {
        toast.error('Não foi possível criar o cliente', {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [accessToken],
  );

  const update = useCallback(
    async (id: string, patch: TenantUpdate): Promise<Tenant | null> => {
      try {
        const idx = customers.findIndex((t) => t.id === id);
        if (idx === -1) {
          toast.error('Cliente não encontrado');
          return null;
        }

        // Plano: endpoint próprio, e primeiro — os ramos abaixo mesclam sobre
        // `base`, que já traz o plano gravado. O modal só
        // manda um `plan_id` diferente quando o admin escolheu outro plano
        // (com "trial" selecionado ele reenvia o atual), então comparar basta.
        let base = customers[idx]!;
        if (patch.plan_id !== undefined && patch.plan_id !== base.plan_id) {
          const dto = await atribuirPlano(id, patch.plan_id, accessToken);
          // Só o que é do plano: o `customerDtoToTenant` preenche contadores
          // ausentes com default (`member_count: 0`, `seats_limit: 10`), e a
          // resposta do `/plan` não os traz.
          base = { ...base, ...planoDaResposta(dto) };
          const comPlano = base;
          setCustomers((prev) => prev.map((t) => (t.id === id ? comPlano : t)));
          setCustomerMutationCount((c) => c + 1);
        }

        // Only call /disable when TRANSITIONING to pausado — not when preserving an already-disabled state.
        if (patch.status === 'pausado' && base.status !== 'pausado') {
          const dto = await apiFetch<CustomerDto>(
            `/app/admin/customers/${encodeURIComponent(id)}/disable`,
            { method: 'PATCH', token: accessToken },
          );
          const updated = customerDtoToTenant(dto);
          setCustomers((prev) => prev.map((t) => (t.id === id ? { ...t, ...updated } : t)));
          setCustomerMutationCount((c) => c + 1);
          return { ...base, ...updated };
        }

        // A volta do pausado. Até 22/10/2026 caía no merge local do fim: a tela
        // mostrava o cliente ativo e o banco seguia `disabled`. Só o status vem da
        // resposta (o backend decide `active` ou `trial` pelo plano): o DTO do
        // `/enable` não traz os contadores, e copiá-lo zeraria o `member_count`.
        if (patch.status !== undefined && patch.status !== 'pausado' && base.status === 'pausado') {
          const dto = await apiFetch<CustomerDto>(
            `/app/admin/customers/${encodeURIComponent(id)}/enable`,
            { method: 'PATCH', token: accessToken },
          );
          const reativado: Tenant = {
            ...base,
            status: customerDtoToTenant(dto).status,
            paused_reason: undefined,
          };
          setCustomers((prev) => prev.map((t) => (t.id === id ? reativado : t)));
          setCustomerMutationCount((c) => c + 1);
          return reativado;
        }

        // tools_enabled: persiste via endpoint dedicado. Grava SÓ o tenant — não
        // mexe nas flags dos membros (spec `ferramentas-so-no-tenant`, FT-07).
        if (patch.tools_enabled !== undefined) {
          const dto = await apiFetch<CustomerDto>(
            `/app/admin/customers/${encodeURIComponent(id)}/tools`,
            {
              method: 'PATCH',
              body: JSON.stringify({ toolsEnabled: patch.tools_enabled }),
              token: accessToken,
            },
          );
          const merged = { ...base, ...customerDtoToTenant(dto), ...patch };
          setCustomers((prev) => prev.map((t) => (t.id === id ? merged : t)));
          setCustomerMutationCount((c) => c + 1);
          return merged;
        }

        // capacity_limits: endpoint dedicado; o patch leva os três tetos. Da
        // resposta só entra o que é de capacidade — ela vem do `findById`, sem
        // `memberCount`, e o `customerDtoToTenant` zeraria o contador.
        if (patch.capacity_limits !== undefined) {
          const dto = await apiFetch<CustomerDto>(
            `/app/admin/customers/${encodeURIComponent(id)}/capacity`,
            {
              method: 'PATCH',
              body: JSON.stringify({ capacityLimits: patch.capacity_limits }),
              token: accessToken,
            },
          );
          const merged = { ...base, capacity_limits: dto.capacityLimits ?? patch.capacity_limits };
          setCustomers((prev) => prev.map((t) => (t.id === id ? merged : t)));
          setCustomerMutationCount((c) => c + 1);
          return merged;
        }

        // Persist all supported fields via PATCH /admin/customers/:id
        const persistableFields =['name', 'legal_name', 'trade_name', 'cnpj', 'email', 'phone', 'website', 'address', 'firstAdminName', 'firstAdminEmail'] as const;
        const hasPersistable = persistableFields.some((f) => (patch as Record<string, unknown>)[f] !== undefined);

        if (hasPersistable) {
          const dto = await apiFetch<CustomerDto>(
            `/app/admin/customers/${encodeURIComponent(id)}`,
            {
              method: 'PATCH',
              body: JSON.stringify({
                name: patch.name,
                legalName: patch.legal_name,
                tradeName: patch.trade_name,
                cnpj: patch.cnpj,
                contactEmail: patch.email,
                phone: patch.phone,
                website: patch.website,
                address: patch.address,
                firstAdminName: patch.firstAdminName,
                firstAdminEmail: patch.firstAdminEmail,
              }),
              token: accessToken,
            },
          );
          const merged = { ...base, ...customerDtoToTenant(dto), ...patch };
          setCustomers((prev) => prev.map((t) => (t.id === id ? merged : t)));
          setCustomerMutationCount((c) => c + 1);
          return merged;
        }

        const merged = { ...base, ...patch };
        setCustomers((prev) => prev.map((t) => (t.id === id ? merged : t)));
        return merged;
      } catch (err) {
        toast.error('Não foi possível atualizar o cliente', {
          description: err instanceof Error ? err.message : undefined,
        });
        throw err;
      }
    },
    [accessToken, customers],
  );

  // Deps = os 4 estados expostos + as 3 funções já memoizadas.
  // `internalTenant` é a constante de módulo MJV_INTERNAL_TENANT, fora das deps.
  // `update` depende de `customers` (lê a lista pra fazer o merge do PATCH),
  // então muda junto com ela — é o preço de não usar updater funcional ali, e
  // tirá-lo das deps devolveria uma lista obsoleta ao caller.
  /* Ordem alfabética por nome, em PT-BR. Fica aqui, no valor derivado, e não no
     `setCustomers` da busca: criar e atualizar um cliente também passam por este
     estado, e ordenar só na chegada deixaria o recém-criado no fim da lista.
     `sensitivity: 'base'` ignora acento e caixa (Álvares junto de Alvares);
     `numeric` põe "Cliente 2" antes de "Cliente 10". `toSorted` não está
     disponível na lib do tsconfig — daí a cópia antes do `sort`, que muta. */
  const tenantsOrdenados = useMemo(
    () =>
      [...customers].sort((a, b) =>
        a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base', numeric: true }),
      ),
    [customers],
  );

  const value = useMemo(
    () => ({
      tenants: tenantsOrdenados,
      internalTenant: MJV_INTERNAL_TENANT,
      loading,
      error,
      refresh,
      create,
      update,
      customerMutationCount,
    }),
    [tenantsOrdenados, loading, error, refresh, create, update, customerMutationCount],
  );

  return (
    <TenantsContext.Provider value={value}>
      {children}
    </TenantsContext.Provider>
  );
}

/** A lista de clientes quando há provider, e `null` quando não há: para quem só
    quer um nome e não pode exigir o provider (o canvas da sessão, 19/10). */
export function useTenantsIfAvailable(): TenantsContextValue | null {
  return useContext(TenantsContext);
}

export function useTenantsContext(): TenantsContextValue {
  const ctx = useContext(TenantsContext);
  if (!ctx) throw new Error('useTenantsContext must be used within TenantsProvider');
  return ctx;
}
