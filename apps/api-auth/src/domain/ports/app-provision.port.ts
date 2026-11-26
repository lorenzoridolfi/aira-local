/**
 * Usuário tal como exposto pela api-app via REST interno. A coluna `id` é o
 * identificador interno; o id do provedor (Google `sub`) é persistido na
 * api-app (coluna histórica `keycloakId`) e não é re-exposto aqui.
 */
export interface AppUser {
  id: string;
  email: string;
  name: string;
  appRole: string;
  tenantId: string;
  status: string;
  /** Foto do perfil Google gravada no último login SSO; `null`/ausente sem foto. */
  avatarUrl?: string | null;
  /**
   * Feature flags efetivas do contexto de tenant atual — mapa único e plano.
   * Resolvido para o próprio tenant (`customer-*`/`admin`) ou para o cliente
   * selecionado (`mjv-*`, via `tenantId`). Omitido quando não há contexto.
   */
  featureFlags?: Record<string, boolean>;
  /**
   * Ferramentas do TENANT em contexto (`tools_enabled` do cliente, resolvido
   * pela api-app com ausente/NULL = `true`), sem a flag do usuário — o web
   * decide menu e área só por elas. Omitido sem cliente em contexto.
   */
  tenantTools?: TenantTools;
}

/** As ferramentas ligadas no tenant (mesmas chaves do `SessionTenantTools` da api-app). */
export interface TenantTools {
  personas_sinteticas: boolean;
  workspaces: boolean;
  ai_squad: boolean;
  /** A Pesquisa Quali do tenant — o menu e a área `/quali` a seguem, sem Personas. */
  pesquisa_quali?: boolean;
}

/**
 * Input de provisionamento. A superfície pública usa `sub` (id do provedor,
 * ex. Google `sub`); o client mapeia `sub`→`keycloakId` no WIRE da api-app.
 */
export interface ProvisionUserInput {
  sub: string;
  email: string;
  name: string;
  /** Claim `picture` do ID token Google. */
  picture?: string;
}

/** @deprecated Mantido por retrocompat; use {@link AppUser}. */
export type ProvisionedUser = AppUser;

export interface IAppUserPort {
  /**
   * Verifica credenciais de login local na api-app.
   * `valid:false` quando senha incorreta / usuário inexistente / sem hash.
   * `tenantId` (opcional) resolve as flags efetivas do cliente selecionado (mjv-*).
   */
  verifyCredentials(
    email: string,
    password: string,
    tenantId?: string,
  ): Promise<{ valid: boolean; user?: AppUser }>;

  /**
   * Busca usuário por email; `null` quando não existe (404).
   * `tenantId` (opcional) resolve as flags efetivas do cliente selecionado (mjv-*).
   */
  findByEmail(email: string, tenantId?: string): Promise<AppUser | null>;

  /** Provisiona usuário (login Google). `sub` mapeia para o id do provedor. */
  provisionUser(input: ProvisionUserInput): Promise<AppUser>;

  /**
   * Carimba o último acesso do usuário (login Google e refresh). Best-effort:
   * NUNCA rejeita — um campo de registro não pode negar uma sessão válida.
   * `avatarUrl` (login Google) regrava a foto do perfil na mesma escrita.
   */
  touchLastAccess(userId: string, avatarUrl?: string): Promise<void>;
}

/** @deprecated Renomeado para {@link IAppUserPort}; alias de retrocompat. */
export type IAppProvisionPort = IAppUserPort;
