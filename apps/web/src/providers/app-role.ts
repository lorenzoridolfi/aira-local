import { useAuth, useIsMjvAdmin, type AppRole } from "./AuthProvider";

// Fonte única das roles aplicacionais conhecidas. Usada para validar
// `user.appRole` independentemente de como foi derivada (claim app_role hoje;
// roles nativas do token após o merge com develop) — o contrato é o VALOR.
//
// Vive aqui (e não no AuthProvider) porque AuthProvider.tsx é skip-worktree
// (carrega o dev-login local que não vai pro pipeline). Este arquivo é normal
// e commitável; importa só símbolos estáveis do AuthProvider.
const KNOWN_APP_ROLES: readonly AppRole[] = [
  "mjv-admin",
  "mjv-member",
  "customer-admin",
  "customer-member",
  "admin",
];

export function isKnownAppRole(role: string | null | undefined): role is AppRole {
  return !!role && (KNOWN_APP_ROLES as readonly string[]).includes(role);
}

// Gate de publicação/edição de workspace (publicar, editar nome, grupo do
// projeto). Hoje = mjv-admin. Helper único: reverter ao mjv-member é trocar
// esta linha. Corrige R1/F12 — `useIsMJV` dava esse poder ao mjv-member.
export function useCanPublishWorkspace(): boolean {
  return useIsMjvAdmin();
}

// Capability "gerir squads" = o Squad Studio inteiro (criar + editar squads,
// incl. autorar lente/fórmula). **Só o mjv-admin**, desde
// 23/09/2026, o que alcança o item de menu E as rotas `/canvas/studio/*`.
//
// Até essa data o mjv-member entrava com concessão do admin
// (`isSquadEditingGranted`). A concessão nunca saiu do papel: não havia tela que
// a ligasse (`setSquadEditingGranted` sem nenhum chamador), nem claim no JWT —
// era um dado de mock alimentando este único ramo. Por isso o ramo saiu inteiro
// em vez de virar `false`: gate concedível sem quem conceda é promessa falsa.
// `mocks/squad-capability-mock.ts` ficou sem consumidor e sobrevive só como
// modelagem, para quando o backend expuser o claim.
//
// ⚠ Isto converge com `canCurateLibrary` e `canCreateSquad` — os três são
// mjv-admin hoje. Seguem SEPARADOS de propósito: mudar quem autora um squad não
// pode mudar quem envia arquivo em Conhecimento.
//
// Função pura (testável) separada do hook que resolve o user atual.
export function canManageSquad(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin";
}

// Gate de UI do Squad Studio. Esconde a área quando falso — não a desabilita: a
// plataforma não anuncia capacidade que o papel nunca terá. Quem barra a ENTRADA
// pela URL é o StudioGuard, que lê este mesmo gate.
export function useCanManageSquad(): boolean {
  return canManageSquad(useAuth().user?.appRole);
}

// O contexto do cliente (spec 2026-10-19 §5.7): a aba com o nome do cliente no
// Squad Studio, com diretrizes, documentos e as regras por squad e por agente. É a
// única parte do estúdio que o mjv-member edita, e é por isso que o gate é SEPARADO
// de `canManageSquad`: o member entra no estúdio por esta capability sem ganhar a
// autoria do acervo. O backend já o autoriza (`tenant.require_mjv_do_cliente`, só
// nos clientes a que está atribuído); isto é o gate de UI.
export function canEditClientContext(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin" || appRole === "mjv-member";
}

export function useCanEditClientContext(): boolean {
  return canEditClientContext(useAuth().user?.appRole);
}

// Curadoria da Biblioteca (/canvas/library): criar squad, criar perfil
// (expert/stakeholder/persona) e enviar arquivo em Conhecimento. O acervo é da
// PLATAFORMA, não do cliente — squads e perfis vêm do corpus curado pela MJV e o
// conhecimento é material de referência compartilhado —, então quem o edita é o
// mjv-admin. Deliberadamente MAIS ESTRITO que `canManageSquad`: aqui o
// mjv-member não entra nem com concessão (a concessão hoje vem de um mock, não
// do backend). Trocar o conjunto autorizado é editar esta linha e só ela.
export function canCurateLibrary(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin";
}

// Hook do gate acima. Esconde as ações de curadoria quando falso — não as
// desabilita: a plataforma não anuncia capacidade que o papel nunca terá.
export function useCanCurateLibrary(): boolean {
  return canCurateLibrary(useAuth().user?.appRole);
}

// O acervo de dossiês: só o mjv-admin o edita (spec 2026-10-20 §5.4). De 23/09 a
// 20/10 o mjv-member também editava, porque a pasta do cliente morava em Dossiês;
// ela mudou para a aba do cliente em 19/10, e a permissão ficou sem motivo, abrindo o
// acervo que vale para todo cliente a quem atende um só. O member segue LENDO Dossiês
// (`canSeeMjvSections`), e o que ele escreve é o dossiê do cliente, na aba dele
// (`canEditClientContext`). Separado de `canCurateLibrary`, que hoje coincide, porque
// quem envia material ao acervo e quem cria squad são decisões diferentes.
export function canEditDossiers(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin";
}

export function useCanEditDossiers(): boolean {
  return canEditDossiers(useAuth().user?.appRole);
}

// As seções da biblioteca que são material da MJV: Dossiês (23/09) e Agentes
// (19/10). O cliente (customer-*) fica com Squads e Sessões: ele usa agente só
// dentro de um squad, e a ficha do squad já mostra a mesa. O critério não é
// editar: na biblioteca o mjv-member também só lê agentes, e desde 20/10 só lê
// dossiês (`canEditDossiers` é do mjv-admin): ver a seção e enviar arquivo nela são
// decisões diferentes.
export function canSeeMjvSections(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin" || appRole === "mjv-member";
}

export function useCanSeeMjvSections(): boolean {
  return canSeeMjvSections(useAuth().user?.appRole);
}

// Criar squad: só o mjv-admin, em QUALQUER tela (usuário, 16/09). Vale para as
// quatro portas: o "Criar squad" do cabeçalho, o card fantasma da prateleira, a
// URL `/canvas/studio/squads/new` e o Duplicar da ficha, que também gera um
// squad novo. Desde 23/09/2026 o conjunto coincide com o de `canManageSquad` e
// o de `canCurateLibrary` — os três são mjv-admin. Ficam separados de
// propósito: mudar quem envia arquivo em Conhecimento, ou quem abre o estúdio,
// não pode mudar quem cria squad.
export function canCreateSquad(appRole: AppRole | null | undefined): boolean {
  return appRole === "mjv-admin";
}

// Hook do gate acima. Esconde as portas de criação, não as desabilita.
export function useCanCreateSquad(): boolean {
  return canCreateSquad(useAuth().user?.appRole);
}

// Acesso às rotas `/settings/*` (spec `settings-somente-mjv-admin`, SET-04).
// A área é do mjv-admin; customer-admin e mjv-member ficam só com Perfil e
// Visão geral — o customer-admin na própria organização, o mjv-member no
// cliente selecionado no combo. O customer-member não entra em nada.
//
// `rawTab` é o valor CRU de `?tab=`, de propósito sem passar pelo resolver de
// legacy do `use-settings-navigation` (`perfil` → `profile`, `uso` → `overview`):
// a matriz da spec aceita duas URLs exatas por perfil, e resolver aqui abriria
// portas que ninguém decidiu abrir. Pelo mesmo motivo `/settings` SEM tab é
// negado a esses perfis — antes o hook caía na Visão geral por default.
//
// O `pathname` chega sem barra final (ver `RequireSettingsAccess`); por isso a
// comparação é exata.
//
// Função pura (testável), no padrão de `canManageSquad`. Quem aplica é o
// `RequireSettingsAccess`, que desloga quando isto dá false.
const SETTINGS_TABS_ABERTAS: readonly string[] = ["profile", "overview"];

export function canAccessSettings(
  appRole: AppRole | null | undefined,
  pathname: string,
  rawTab: string | null,
): boolean {
  if (appRole === "mjv-admin") return true;
  if (appRole !== "customer-admin" && appRole !== "mjv-member") return false;
  return pathname === "/settings" && rawTab !== null && SETTINGS_TABS_ABERTAS.includes(rawTab);
}
