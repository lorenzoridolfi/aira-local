import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { API_BASE } from '@/lib/env';
import { getCookie } from '@/lib/api';
import { setAuthRefreshHandler } from '@/lib/auth-session';
import { legacyNamesForSession, resolveFlagWithLegacy } from '@/features/tenants/feature-flag-alias';
import { useTenant } from './TenantProvider';

// Roles conhecidas. Backend hoje (api-auth ROLES) provisiona apenas
// 'mjv-member' | 'customer-member' | 'admin'. 'mjv-admin' e 'customer-admin'
// estão planejadas para §3.4 e já são referenciadas por mocks/panels.
export type AppRole =
  | 'mjv-admin'
  | 'mjv-member'
  | 'customer-admin'
  | 'customer-member'
  | 'admin';

// `demo_febraban` NÃO é uma ferramenta revogável como as demais: é o perfil de
// apresentação do demo (ver providers/demo-profile.ts). Fica de fora do
// DEFAULT_ON abaixo — chave ausente tem de significar "desligado".
//
// As chaves de ferramenta são as MESMAS de `TenantToolsEnabled`: o admin grava
// a flag com a chave da tool (`FeatureToggleMatrix`, cascata do cliente), e é
// essa chave que o backend devolve em `featureFlags`. Quando elas divergiam
// (`generate_personas` aqui, 'Personas' no banco), revogar não bloqueava nada.
export type FeatureKey =
  | 'workspaces'
  // Cobre a área inteira: gerar personas E rodar pesquisa quali.
  | 'personas_sinteticas'
  // Recurso dentro de Personas, do cliente e não do membro: desligado, os botões
  // de pesquisa ficam desabilitados e nada some (ver tools-meta, RECURSO_META).
  | 'pesquisa_quali'
  | 'ai_squad'
  | 'create_workspace'
  | 'demo_febraban';

// DTO da API — espelho exato do que o backend envia.
interface UserDto {
  id: string;
  email: string;
  name: string;
  app_role: string;
  // Foto do perfil Google (gravada no login SSO). Ausente/null sem foto.
  avatarUrl?: string | null;
  // Feature flags efetivas resolvidas pelo backend — mapa único e plano para o
  // contexto de tenant atual (próprio tenant p/ customer-*/admin; cliente
  // selecionado p/ mjv-*). Omitido quando não há contexto.
  featureFlags?: Record<string, boolean>;
  // Tools do TENANT em contexto (`tools_enabled` resolvido pelo backend), sem
  // a flag do usuário. Omitido sem cliente em contexto (mjv-* sem cliente,
  // mjv-member sem atribuição).
  tenantTools?: TenantTools;
}

/** As tools ligadas no tenant — chaves de `TenantToolsEnabled` — e a Pesquisa
 *  Quali, que no menu e na área `/quali` anda sozinha, sem Personas (spec
 *  `sidebar-pesquisa-independente-de-personas`). */
export type TenantToolKey = 'personas_sinteticas' | 'workspaces' | 'ai_squad' | 'pesquisa_quali';
export type TenantTools = Record<Exclude<TenantToolKey, 'pesquisa_quali'>, boolean> & {
  pesquisa_quali?: boolean;
};

// Contrato novo (RS256): o corpo NÃO traz refresh_token — ele vai como cookie
// HttpOnly `aira_rt`. O CSRF legível vai no cookie `aira_csrf`.
interface LoginApiResult {
  access_token: string;
  expires_in: number;
  token_type: string;
  user: UserDto;
}

// O refresh passou a devolver o mesmo shape de `user` do login (T6) — antes era
// só { access_token, expires_in }. `user` pode faltar em respostas antigas/edge.
interface RefreshApiResult {
  access_token: string;
  expires_in: number;
  user?: UserDto;
}

// Modelo de domínio do frontend — camelCase em todo o resto do código.
export interface User {
  id: string;
  email: string;
  name: string;
  appRole: AppRole;
  avatarInitials: string;
  // Foto do perfil Google; ausente → avatar gerado (useUserAvatar).
  avatarUrl?: string;
  // Tenants visíveis ao mjv-member (autorização concedida pelo mjv-admin).
  // mjv-admin não usa esse campo (vê todos). Backend ainda não expõe — vai vir
  // como claim do JWT quando o endpoint /me for fechado.
  mjvScopeTenants?: string[];
  // Feature flags efetivas do contexto de tenant atual (mapa único e plano).
  // Para mjv-*, recarregadas ao trocar de cliente (via refreshForTenant).
  // Default-on aplicado no hook useCanUseFeature.
  featureFlags: Record<string, boolean>;
  // Tools do tenant em contexto, cruas. Sidebar e guards de área leem
  // (useTenantTool / RequireTenantTool).
  tenantTools?: TenantTools;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  accessToken: string | null;
  login: (credentials: LoginCredentials) => Promise<User>;
  logout: () => void;
  // O refresh agora vive em cookie HttpOnly; só o access importa aqui. O 2º
  // argumento é o `user` do corpo da resposta (flags, tools, avatar) — sem ele,
  // esses campos só chegam no próximo refresh.
  setTokens: (accessToken: string, apiUser?: UserDto) => void;
  // Re-resolve as feature flags efetivas para o cliente selecionado (mjv-*).
  // Chamado pelo TenantProvider ao trocar de cliente: força um /auth/refresh
  // com o header x-customer-id. `null` => sem cliente (flags vazias).
  refreshForTenant: (tenantId: string | null) => Promise<void>;
}

interface LoginCredentials {
  email: string;
  password: string;
  captchaToken?: string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function parseJwtPayload(token: string): Record<string, unknown> {
  const [, payload] = token.split('.');
  return JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
}

// O JWT do Keycloak NAO traz a role aplicacional como claim de topo (`app_role`):
// ela vem nas roles nativas do token — `realm_access.roles` (roles de realm) e
// `resource_access[client].roles` (roles de client) — junto com roles internas
// (offline_access, uma_authorization, default-roles-*). E a MESMA fonte que o
// api-gateway usa para derivar `x-app-roles` (ver auth.helpers.ts). Aqui filtramos
// pelas que casam com AppRole e colapsamos para uma única role por prioridade
// (admin vence member), preservando o contrato `user.appRole: AppRole` do front.
const APP_ROLE_PRIORITY: AppRole[] = [
  'mjv-admin',
  'customer-admin',
  'mjv-member',
  'customer-member',
  'admin',
];

function nativeRolesFromToken(token: string): string[] {
  const claims = parseJwtPayload(token) as {
    realm_access?: { roles?: string[] };
    resource_access?: Record<string, { roles?: string[] }>;
  };
  const realm = claims.realm_access?.roles ?? [];
  const client = Object.values(claims.resource_access ?? {}).flatMap((c) => c.roles ?? []);
  return [...new Set([...realm, ...client])];
}

/**
 * Extrai a role aplicacional (AppRole) do access token a partir das roles nativas
 * do Keycloak. Retorna '' quando o token não carrega nenhuma AppRole conhecida.
 */
export function appRoleFromToken(token: string): AppRole | '' {
  const roles = nativeRolesFromToken(token);
  return APP_ROLE_PRIORITY.find((r) => roles.includes(r)) ?? '';
}

function buildAvatarInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

function buildUser(dto: UserDto): User {
  return {
    id: dto.id,
    email: dto.email,
    name: dto.name,
    appRole: dto.app_role as AppRole,
    avatarInitials: buildAvatarInitials(dto.name),
    avatarUrl: dto.avatarUrl ?? undefined,
    featureFlags: dto.featureFlags ?? {},
    tenantTools: dto.tenantTools,
  };
}

// Usado quando reconstruímos o User a partir do JWT (refresh / boot).
// Claims do Keycloak vêm snake_case; mapeamos para UserDto antes do buildUser.
function userDtoFromJwt(token: string, fallbackEmail = ''): UserDto {
  const claims = parseJwtPayload(token);
  return {
    id: String(claims['sub'] ?? ''),
    email: String(claims['email'] ?? fallbackEmail),
    name: String(claims['name'] ?? ''),
    app_role: appRoleFromToken(token),
  };
}

// Envia o cabeçalho X-CSRF-Token (double-submit) lendo o cookie legível
// `aira_csrf`. O refresh propriamente dito (`aira_rt`) é HttpOnly e vai sozinho
// no browser via credentials:'include'. Retorna {} quando o cookie não existe —
// o backend então rejeita (401), caindo no fluxo deslogado.
function csrfHeader(): Record<string, string> {
  const token = getCookie('aira_csrf');
  return token ? { 'X-CSRF-Token': token } : {};
}

// Chave do cliente selecionado no sessionStorage — espelha STORAGE_KEY do
// TenantProvider. Lida aqui diretamente (no boot/login) para não acoplar a
// ordem de montagem dos providers.
const SELECTED_CUSTOMER_STORAGE_KEY = 'currentTenantId';

// Header `x-customer-id` com o cliente SELECIONADO (mjv-* cross-tenant) — mesma
// convenção já usada no produto (ex.: entrevistas-api): o gateway o encaminha
// intacto e o upstream valida contra os assignments. Vazio quando não há cliente
// (mjv cross-tenant / customer sem seleção).
function customerIdHeader(tenantId: string | null): Record<string, string> {
  return tenantId ? { 'x-customer-id': tenantId } : {};
}

function storedSelectedCustomer(): string | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage.getItem(SELECTED_CUSTOMER_STORAGE_KEY);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  // Tentamos sempre o refresh-on-init (o cookie é HttpOnly e não dá pra
  // inspecionar daqui), então começamos em loading e liberamos no finally.
  const [isLoading, setIsLoading] = useState(true);

  // `apiUser` (corpo HTTP do login/refresh) carrega as feature flags resolvidas
  // pelo backend — o JWT NAO as traz. A identidade/role continua derivada do
  // token (fonte única, evita divergência); só as flags vêm do corpo. Quando
  // o corpo não trouxer `user` (refresh antigo/edge), preservamos as flags já
  // presentes no user atual em vez de zerá-las.
  const setTokensInternal = useCallback((at: string, apiUser?: UserDto) => {
    setAccessToken(at);
    try {
      const fromToken = userDtoFromJwt(at);
      setUser((prev) => {
        const built = buildUser({
          ...fromToken,
          featureFlags: apiUser?.featureFlags,
          tenantTools: apiUser?.tenantTools,
          avatarUrl: apiUser?.avatarUrl,
        });
        // Sem `user` no corpo (refresh antigo/edge): preserva as flags e o
        // avatar vigentes em vez de zerá-los. Com `user` presente, o corpo
        // vence — inclusive vazio (ex.: mjv saindo para cross-tenant).
        if (!apiUser && prev) {
          built.featureFlags = prev.featureFlags;
          built.tenantTools = prev.tenantTools;
          built.avatarUrl = prev.avatarUrl;
        }
        return built;
      });
    } catch {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  // Sequência de refreshes em voo: trocas de cliente em sequência rápida
  // disparam vários /auth/refresh; só a resposta da ÚLTIMA chamada é aplicada
  // (latest-wins), evitando estado inconsistente e rotações concorrentes que
  // poderiam disparar a detecção de reuso do refresh token.
  const refreshSeq = useRef(0);

  // Força um /auth/refresh resolvendo as flags efetivas para `tenantId` (cliente
  // selecionado). O refresh vem do cookie HttpOnly `aira_rt`; o cliente vai no
  // header x-customer-id. `null` => sem cliente (flags vazias). Nunca rejeita.
  const refreshForTenant = useCallback(
    async (tenantId: string | null): Promise<void> => {
      const seq = ++refreshSeq.current;
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { ...csrfHeader(), ...customerIdHeader(tenantId) },
        });
        if (!res.ok) throw new Error('refresh failed');
        const tokens = (await res.json()) as RefreshApiResult;
        // Ignora respostas obsoletas: outra troca já disparou um refresh mais novo.
        if (seq !== refreshSeq.current) return;
        setTokensInternal(tokens.access_token, tokens.user);
      } catch {
        if (seq !== refreshSeq.current) return;
        // 401 / rede: simplesmente não autenticado. Sem erro ruidoso.
        setAccessToken(null);
        setUser(null);
      }
    },
    [setTokensInternal],
  );

  // Refresh "genérico" usado pela ponte auth-session (apiFetch reagindo a 401
  // fora do React). Mesmo padrão latest-wins de `refreshForTenant`, mas sempre
  // com o cliente persistido atual (nunca um parâmetro) — quem chama não sabe
  // qual é o tenant selecionado. Nunca rejeita: falha vira null.
  const refreshAccessToken = useCallback(async (): Promise<string | null> => {
    const seq = ++refreshSeq.current;
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { ...csrfHeader(), ...customerIdHeader(storedSelectedCustomer()) },
      });
      if (!res.ok) throw new Error('refresh failed');
      const tokens = (await res.json()) as RefreshApiResult;
      // Ignora respostas obsoletas: outro refresh mais novo já está em voo/aplicado.
      if (seq !== refreshSeq.current) return null;
      setTokensInternal(tokens.access_token, tokens.user);
      return tokens.access_token;
    } catch {
      if (seq !== refreshSeq.current) return null;
      setAccessToken(null);
      setUser(null);
      return null;
    }
  }, [setTokensInternal]);

  // Registra o handler "vivo" na ponte (lib/auth-session) usada pelo apiFetch
  // fora da árvore React para reagir a 401 com um refresh único + replay.
  // Desregistra no unmount para não deixar closure obsoleta viva.
  useEffect(() => {
    setAuthRefreshHandler(refreshAccessToken);
    return () => setAuthRefreshHandler(null);
  }, [refreshAccessToken]);

  // StrictMode (dev) invoca este efeito 2x. Como `/auth/refresh` tem efeito
  // colateral (rotaciona os cookies) e setar o access token 2x faz cada hook
  // dependente de `accessToken` refazer o fetch, guardamos com um ref para
  // rodar exatamente uma vez. Em produção o StrictMode não duplica (no-op).
  const didRefresh = useRef(false);

  useEffect(() => {
    if (didRefresh.current) return;
    didRefresh.current = true;

    // Rotas públicas de auth: sem sessão esperada, não faz sentido chamar
    // /auth/refresh — o cookie RT não existe e o 401 seria ruído. Libera o
    // loading imediatamente para não bloquear a renderização do login.
    const PUBLIC_AUTH_PATHS = ['/login', '/forgot-password'];
    if (PUBLIC_AUTH_PATHS.includes(window.location.pathname)) {
      setIsLoading(false);
      return;
    }

    // Boot: refresh com o cliente persistido (mjv-*) para restaurar as flags do
    // contexto. customer-*/admin ignoram o header (backend resolve o próprio tenant).
    refreshForTenant(storedSelectedCustomer()).finally(() => {
      setIsLoading(false);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setTokens = useCallback(
    (at: string, apiUser?: UserDto) => {
      setTokensInternal(at, apiUser);
    },
    [setTokensInternal],
  );

  const login = useCallback(
    async ({ email, password, captchaToken }: LoginCredentials): Promise<User> => {
      // credentials:'include' para receber e gravar os cookies aira_rt/aira_csrf.
      // Envia o cliente persistido (mjv-*) p/ resolver as flags efetivas no login.
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...customerIdHeader(storedSelectedCustomer()),
        },
        body: JSON.stringify({ email, password, captcha_token: captchaToken ?? '' }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? String(res.status));
      }
      const data = (await res.json()) as LoginApiResult;
      setTokensInternal(data.access_token, data.user);
      // Role derivada do token (roles nativas), não do DTO da API — mesma fonte
      // do estado armazenado em setTokensInternal, evitando divergência. As flags
      // vêm do corpo (data.user), não do JWT.
      return buildUser({
        ...userDtoFromJwt(data.access_token),
        featureFlags: data.user?.featureFlags,
        tenantTools: data.user?.tenantTools,
        avatarUrl: data.user?.avatarUrl,
      });
    },
    [setTokensInternal],
  );

  const logout = useCallback(() => {
    // Cookie HttpOnly + CSRF revogam o refresh no backend e limpam os cookies.
    fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...csrfHeader() },
    }).catch(() => {});
    setUser(null);
    setAccessToken(null);
  }, []);

  // Deps = os 3 estados expostos + as 4 funções. `isAuthenticated` deriva de
  // `user`, então não é dep própria. Todas as funções já são useCallback com
  // deps corretas (`setTokensInternal` é [] e usa updater funcional em setUser,
  // logo nenhuma delas carrega closure obsoleta).
  const value = useMemo(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      accessToken,
      login,
      logout,
      setTokens,
      refreshForTenant,
    }),
    [user, isLoading, accessToken, login, logout, setTokens, refreshForTenant],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useIsMJV(): boolean {
  return useAuth().user?.appRole.startsWith('mjv-') ?? false;
}

export function useIsMjvAdmin(): boolean {
  return useAuth().user?.appRole === 'mjv-admin';
}

export function useIsMjvMember(): boolean {
  return useAuth().user?.appRole === 'mjv-member';
}

export function useIsCustomerAdmin(): boolean {
  return useAuth().user?.appRole === 'customer-admin';
}

// Flags habilitadas por padrão quando o backend não envia um valor explícito
// para a chave (default-on). Mantém a UI funcional em perfis/ambientes que
// ainda não resolvem flags.
const DEFAULT_ON = new Set<FeatureKey>([
  'workspaces',
  'personas_sinteticas',
  'pesquisa_quali',
  'ai_squad',
  'create_workspace',
]);

// As tools do cliente: as chaves que o admin revoga por cliente e por membro.
const CLIENT_TOOLS = new Set<FeatureKey>([
  'workspaces',
  'personas_sinteticas',
  'pesquisa_quali',
  'ai_squad',
]);

// Resolve a feature gate a partir do mapa plano `user.features` (flags efetivas
// do contexto atual, já resolvidas pelo backend e recarregadas ao trocar de
// cliente). Ausência de valor explícito => default-on da chave.
//
// ⚠ Aqui existiu, e foi REMOVIDA de propósito, uma guarda que negava
// `workspaces` a todo `mjv-*` sem cliente selecionado. Ela nasceu para impedir
// que a área carregasse dados fora do contexto de um cliente — e esse trabalho
// hoje é feito no lugar certo: `useTenantScope` adia as leituras e as telas de
// Espaços mostram o `SelectCustomerState` pedindo a escolha. Esconder o item do
// menu deixava o MJV sem caminho até essa tela. Se a guarda voltar, o menu some
// de novo: o problema não é a flag, é o gate — que já existe.
//
// O que voltou é o INVERSO, e só para as tools do cliente: `mjv-*` sem cliente
// selecionado não é barrado por elas. Sem cliente não há contrato de cliente a
// aplicar, e o que chega em `featureFlags` é a baseline do próprio usuário, que
// nasce com `workspaces: false` para todo @mjv.com.br (api-app `user.repository`).
// Barrar por ela deixava o MJV com Espaços desabilitado antes de escolher o
// cliente. Com cliente selecionado, vale o que o admin definiu para ele.
export function useCanUseFeature(key: FeatureKey): boolean {
  const { user } = useAuth();
  // Antes do early return: a ordem dos hooks não pode depender de `user`.
  const { currentTenantId } = useTenant();
  if (!user) return false;
  if (CLIENT_TOOLS.has(key) && user.appRole.startsWith('mjv-') && currentTenantId === null) {
    return true;
  }
  // Até o backfill, a flag pode estar gravada com um dos nomes antigos. A tool
  // da área de Personas agrega os três por OR: quem tinha Personas OU Quali
  // continua entrando (ver features/tenants/feature-flag-alias). `pesquisa_quali`
  // fica fora da soma: na sessão ela é a Quali do cliente, não Personas.
  const resolvido = resolveFlagWithLegacy(
    key,
    (nome) => user.featureFlags?.[nome],
    legacyNamesForSession(key),
  );
  return resolvido ?? DEFAULT_ON.has(key);
}

/**
 * A tool está ligada no TENANT em contexto? Lê só `user.tenantTools` — nunca a
 * flag do usuário (`featureFlags`). É o gate dos menus da sidebar e dos guards
 * de área (spec `ferramentas-so-no-tenant`, 30/09/2026); as ações dentro da
 * área seguem no `useCanUseFeature`.
 *
 * `tenantTools` ausente = `false`: sem cliente em contexto não há tenant (mjv-*
 * sem cliente), e backend anterior a este campo também não o manda.
 *
 * Chave ausente num `tenantTools` presente = ligada, a regra do `tools_enabled`
 * (D-7): o backend anterior à Quali na sessão não a manda, e ela não pode sumir
 * do menu por isso.
 */
export function useTenantTool(key: TenantToolKey): boolean {
  const { user } = useAuth();
  const tools = user?.tenantTools;
  return tools !== undefined && tools[key] !== false;
}
