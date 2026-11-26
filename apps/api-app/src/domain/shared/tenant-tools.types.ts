export interface TenantToolsEnabled {
  /** Cobre a área inteira: gerar personas E rodar pesquisa quali. */
  personas_sinteticas: boolean;
  workspaces: boolean;
  ai_squad: boolean;
}

/** A chave de uma tool — o mesmo nome que a flag do usuário usa. */
export type ToolKey = keyof TenantToolsEnabled;

/**
 * O `tenants.tools_enabled` gravado: as tools e os RECURSOS do cliente.
 *
 * Um recurso mora dentro de uma tool e só o mjv-admin o altera, no drill-in do
 * cliente. Fica fora de `TenantToolsEnabled` de propósito: não é tool, não entra
 * na matriz do membro — chega ao usuário pela leitura (`resolveUserFeatureFlags`).
 */
export interface TenantToolsSettings extends TenantToolsEnabled {
  /**
   * Pesquisa Quali, recurso de Personas. Desligada, os botões de criar pesquisa
   * ficam desabilitados e nada some. Ausente vale ligada.
   */
  pesquisa_quali?: boolean;
}

/**
 * As tools do cliente como a SESSÃO as entrega (`tenantTools`): as três tools e
 * a Pesquisa Quali, cada uma com o seu valor do `tools_enabled`. A Quali entra
 * porque o item "Pesquisas Quali" do sidebar e a área `/quali` seguem a Quali do
 * tenant, independente de Personas (spec `sidebar-pesquisa-independente-de-personas`).
 */
export interface SessionTenantTools extends TenantToolsEnabled {
  pesquisa_quali: boolean;
}
