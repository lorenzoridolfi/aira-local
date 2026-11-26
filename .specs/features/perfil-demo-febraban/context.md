# Perfil demo-febraban — decisões do usuário

Decisões tomadas na fase de Specify (2026-08-12). Cada uma fecha uma área
cinzenta que teria mudado materialmente o desenho.

## D-01 — Ativação do perfil: feature flag do backend

**Decisão**: o perfil é uma feature flag (`demo_febraban`) resolvida pelo
`useCanUseFeature`/`AuthProvider`, por usuário/cliente.

**Alternativas descartadas**:
- Role/AppRole nova no Keycloak — exigiria provisionar role no KC compartilhado
  da MJV e mexer em `APP_ROLE_PRIORITY`/`KNOWN_APP_ROLES`; acopla apresentação a
  autorização.
- Env de build (`VITE_PROFILE`) — um mesmo deploy não atenderia perfil padrão e
  demo ao mesmo tempo.
- Rota dedicada `/demo/febraban` — duplicaria o roteamento.

**Consequência**: o mecanismo de gate já existe ponta a ponta. O modelo do
backend é livre (`FeatureFlag = { name, enable }[]` em
`apps/api-app/src/domain/shared/feature-flag.types.ts`), então **não há migração
de schema**: basta o registro da flag no usuário/assignment. `DEFAULT_ON` do
front e do backend NÃO recebe a chave — perfil ausente = desligado.

## D-02 — Componente de desafio: só no perfil demo-febraban

**Decisão**: o `ChallengeSuggestions` só monta quando o perfil está ativo. A home
padrão do Plataform permanece exatamente como está hoje.

**Consequência**: `HomeView.tsx` ganha um único ponto condicional; a regressão da
home padrão é verificável por teste (perfil desligado ⇒ o accordion não existe no
DOM).

## D-03 — Sidebar: componente novo separado

**Decisão**: portar como `AppSidebarDemoFebraban.tsx`; o `AppLayout` escolhe qual
sidebar montar pelo perfil. O `AppSidebarMVP.tsx` atual (443 linhas, com Espaços,
Clientes, UserMenu e 4 feature gates) **não é tocado**.

**Alternativa descartada**: ramificar dentro do `AppSidebarMVP` — engordaria um
componente já grande e arriscaria a navegação de todos os perfis.

## D-04 — Conteúdo dos desafios: portar o `challenge-suggestions.ts`

**Decisão**: copiar os temas e desafios do febraban como estão (recorte
financeiro/FEBRABAN), como dado estático no Plataform.

**Alternativas descartadas**: revisar o texto depois (adiaria a validação do
componente); derivar do catálogo real de squads (vira integração, não porte).

**Consequência conhecida**: o campo `expectedSquadId` existe no febraban para
travar o roteamento heurístico da triagem local (`select-squad.ts`). O Plataform
**não tem** `select-squad.ts` — a triagem é do backend — e o id
`squad-impact-simulation` (tema "Risco & compliance") **não existe** no catálogo
do Plataform. O campo é portado como documentação; o teste de roteamento do
febraban não é portável. Ver "Out of Scope" na spec.

## D-05 — Rodapé da sidebar mantém a saída da conta *(decisão do agente)*

**Decisão**: o rodapé do `AppSidebarDemoFebraban` traz `ThemeToggle` **e**
`UserMenu`, não só o `ThemeToggle` como no febraban.

**Motivo**: o febraban é um totem público sem login real; o Plataform exige
autenticação (`AuthGuard`). Portar o rodapé literalmente deixaria o usuário do
perfil sem caminho para sair da conta.

**Reversível**: se a intenção for espelhar o totem char-for-char, basta remover o
`UserMenu` — está isolado num único bloco do rodapé (DFEB-08).
