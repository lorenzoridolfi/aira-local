import type { MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';
import { toEffectiveFeatureFlags, QUALI_KEY } from '../../domain/shared/feature-flags';
import { resolveTenantTools } from '../../domain/shared/tenant-tools';
import type { SessionTenantTools, TenantToolsEnabled, TenantToolsSettings } from '../../domain/shared/tenant-tools.types';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import type { GetTenantToolsUseCase } from '../customer/get-tenant-tools.usecase';

export interface ResolveUserFeatureFlagsInput {
  id: string;
  appRole: string;
  tenantId: string;
  featureFlags: FeatureFlag[] | null;
}

export interface ResolvedUserFeatureFlags {
  /**
   * As flags do PRÓPRIO usuário (membro ou atribuição), cruas: nem o plano nem
   * o tenant as capam (D-8). Decidem as AÇÕES (ex.: criar persona).
   */
  featureFlags?: Record<string, boolean>;
  /**
   * As tools do `tools_enabled` do cliente em contexto (`resolveTenantTools`:
   * NULL ou chave ausente = ligada) e a Quali dele. Decidem o MENU do sidebar e
   * os guards de ÁREA do web (spec `ferramentas-so-no-tenant`, D-3/D-4; a Quali,
   * spec `sidebar-pesquisa-independente-de-personas`). Cliente inexistente =
   * tudo `false`. Ausente quando não há cliente em contexto (`mjv-*` sem
   * cliente, `mjv-member` sem atribuição).
   */
  tenantTools?: SessionTenantTools;
}

/** Cliente que não existe: nenhuma tool, e a Quali desligada. */
const NENHUMA_TOOL: TenantToolsEnabled = {
  personas_sinteticas: false,
  workspaces: false,
  ai_squad: false,
};

/** O que a leitura precisa saber do cliente em contexto. */
interface ContextoDoCliente {
  /** As tools do `tools_enabled` do cliente, resolvidas. */
  tools: TenantToolsEnabled;
  /** A Quali no `tools_enabled` do cliente. Ausente vale ligada. */
  qualiLigada: boolean;
}

/**
 * Crava a Quali no mapa.
 *
 * Vale a flag do PRÓPRIO usuário (membro ou atribuição) quando ele tem uma: a
 * matriz do membro pode gravá-la (override individual, como as tools). Sem flag
 * individual — o mjv-admin sem atribuição, ou usuário que nunca a teve gravada —
 * vale a Quali do cliente.
 *
 * Não depende de Personas: a edição da Pesquisa Quali segue só a tool de
 * pesquisa do usuário (spec `quali-edicao-pela-tool-de-pesquisa`, QED-01). A
 * sessão e a matriz já não somam `pesquisa_quali` a Personas por OR
 * (`legacyNamesForSession`), então ela ligada não ressuscita Personas.
 */
function fixarQuali(
  flags: Record<string, boolean>,
  qualiDoCliente: boolean,
): Record<string, boolean> {
  return { ...flags, [QUALI_KEY]: flags[QUALI_KEY] ?? qualiDoCliente };
}

/**
 * O `tenantTools` da sessão: as tools e a Quali do CLIENTE, sem a flag do
 * usuário. A Quali vai crua — ligada mesmo com Personas desligada no tenant: o
 * item "Pesquisas Quali" e a área `/quali` vivem sem Personas.
 */
function tenantToolsDaSessao(cliente: ContextoDoCliente): SessionTenantTools {
  return { ...cliente.tools, pesquisa_quali: cliente.qualiLigada };
}

/**
 * As tools do cliente e a Quali dele, numa leitura só do `tools_enabled`.
 *
 * `CustomerNotFoundError` vira "nenhuma tool" — e não erro: autenticar não pode
 * passar a depender da existência da linha do cliente. Um tenant órfão (dado
 * antigo, cliente removido) derrubaria o login inteiro com 404. O erro é
 * capturado por TIPO, não com `catch` cego, para que indisponibilidade de banco
 * continue subindo em vez de virar "sem tools" silencioso.
 *
 * `null` só quando não há `getTenantTools`: é a costura dos testes que não
 * falam de tenant. Os dois chamadores de produção sempre o injetam.
 */
async function contextoDoCliente(
  getTenantTools: GetTenantToolsUseCase | undefined,
  customerId: string,
): Promise<ContextoDoCliente | null> {
  if (!getTenantTools) return null;
  let gravado: TenantToolsSettings | null;
  try {
    gravado = await getTenantTools.execute(customerId);
  } catch (err) {
    if (!(err instanceof CustomerNotFoundError)) throw err;
    return { tools: { ...NENHUMA_TOOL }, qualiLigada: false };
  }
  return {
    tools: resolveTenantTools(gravado),
    qualiLigada: gravado?.pesquisa_quali !== false,
  };
}

/**
 * Resolve as feature flags do usuário e as tools do cliente em CONTEXTO:
 * - `customer-*` ou `admin` → flags do próprio usuário; `tenantTools` do próprio
 *   tenant (`tenantId` do parâmetro é ignorado).
 * - `mjv-*` com `tenantId` E assignment naquele cliente → flags da atribuição;
 *   `tenantTools` do cliente (D-8).
 * - `mjv-admin` com `tenantId` e sem assignment → flags vazias (só o default) e
 *   `tenantTools` do cliente (ele gerencia todos os clientes e não tem
 *   assignment em nenhum).
 * - `mjv-*` sem `tenantId` → flags do próprio usuário, sem `tenantTools`: não há
 *   cliente, e o front mantém o escape do MJV que não opera em nome de ninguém.
 * - `mjv-member` com `tenantId` e sem assignment → `{}` (sem acesso ao cliente).
 * - Demais perfis → `{}`.
 *
 * **Os dois níveis são independentes** (spec `ferramentas-so-no-tenant`):
 *
 * | Nível | Onde mora | Decide |
 * |---|---|---|
 * | tenant | `tenants.tools_enabled` → `tenantTools` | o menu e a área |
 * | usuário | flag do membro/atribuição → `featureFlags` | as ações |
 *
 * Nenhum capa o outro na leitura, e o plano não entra: ele não carrega
 * ferramenta. A única regra cruzada é a da Quali (`fixarQuali`), que é recurso
 * do cliente e não tool.
 *
 * Não vaza dado de cliente alheio: para `mjv-member`, só resolve quando há
 * assignment explícito naquele cliente.
 */
export async function resolveUserFeatureFlags(
  user: ResolveUserFeatureFlagsInput,
  assignmentRepo: MjvAssignmentRepository,
  tenantId?: string,
  getTenantTools?: GetTenantToolsUseCase,
): Promise<ResolvedUserFeatureFlags> {
  if (user.appRole.startsWith('customer-') || user.appRole === 'admin') {
    const flags = toEffectiveFeatureFlags(user.featureFlags);
    const cliente = await contextoDoCliente(getTenantTools, user.tenantId);
    return {
      featureFlags: cliente ? fixarQuali(flags, cliente.qualiLigada) : flags,
      ...(cliente && { tenantTools: tenantToolsDaSessao(cliente) }),
    };
  }

  if (user.appRole.startsWith('mjv-')) {
    if (!tenantId) {
      return { featureFlags: toEffectiveFeatureFlags(user.featureFlags) };
    }
    const assignment = await assignmentRepo.findByUserAndCustomer(user.id, tenantId);

    // Sem atribuição, o papel decide — e a diferença não é de grau:
    //
    // - `mjv-member`: a atribuição **é** a concessão de acesso àquele cliente.
    //   Sem ela não há o que resolver, e devolver a configuração do cliente
    //   seria contar de um cliente que não é dele. Segue `{}`.
    // - `mjv-admin`: ele gerencia TODOS os clientes e por isso não tem
    //   atribuição em nenhum — este ramo é o caso NORMAL dele, e ele recebe as
    //   tools do cliente. Não há o que vazar: o mjv-admin já lê o
    //   `tools_enabled` de qualquer cliente pelo painel de administração.
    if (!assignment && user.appRole !== 'mjv-admin') {
      return {};
    }

    const flags = toEffectiveFeatureFlags(assignment?.featureFlags ?? null);
    const cliente = await contextoDoCliente(getTenantTools, tenantId);
    return {
      featureFlags: cliente ? fixarQuali(flags, cliente.qualiLigada) : flags,
      ...(cliente && { tenantTools: tenantToolsDaSessao(cliente) }),
    };
  }

  return {};
}
