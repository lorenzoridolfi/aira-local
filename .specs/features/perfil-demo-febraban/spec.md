# Perfil demo-febraban — especificação

## Problem Statement

O demo `aira-demo-febraban` (totem da Febraban Tech) evoluiu num fork do
frontend com dois elementos que a plataforma não tem: o componente de sugestões
de desafio na home e uma sidebar enxuta, de navegação plana. Hoje esses
elementos só existem no fork — para demonstrar a experiência na plataforma é
preciso rodar outro projeto. Queremos trazê-los para `Plataform/apps/web` como um
**perfil** ativável por conta, sem alterar o que os demais perfis veem.

O ponto de partida é favorável: `HomeView.tsx` das duas bases é **idêntico**,
exceto pelo `ChallengeSuggestions`. A sidebar, ao contrário, divergiu forte (443
linhas na plataforma × 227 no demo) e precisa de porte com adaptação.

## Goals

- [ ] Um perfil `demo-febraban`, ligado por feature flag por usuário/cliente, que
      troca o shell de navegação e a home sem tocar nos demais perfis.
- [ ] Componente de desafio (`ChallengeSuggestions`) funcional na home do perfil:
      abrir o accordion, trocar de tema e preencher o `PromptBar` com um clique.
- [ ] Sidebar do `aira-demo-febraban` rodando na plataforma, com as rotas reais
      do Plataform (`/canvas/library/*`), sem imports inexistentes.
- [ ] Zero regressão visual ou funcional com a flag desligada (o padrão).

## Out of Scope

| Item | Motivo |
| --- | --- |
| `MjvBottomBar`, `IdleReset`, `RunModeProvider initialAuto`, `SidebarProvider defaultOpen={false}` | Comportamentos de hardware de totem (reset entre visitantes, piloto automático). O pedido é home + sidebar. |
| Porte do `challenge-suggestions.test.ts` (roteamento por squad) | O Plataform não tem `select-squad.ts` — a triagem é do backend. O teste trava uma heurística que não existe aqui. |
| Corrigir/alinhar `expectedSquadId` ao catálogo do Plataform | `squad-impact-simulation` não existe em `aira-squad-mock-data.ts`. O campo entra como documentação; alinhar o catálogo é outro trabalho. |
| Alterar a home dos demais perfis | Decisão D-02: o desafio é exclusivo do perfil. |
| Publicar as URLs externas de Personas / Pesquisas Quali | As URLs não existem (`null` no febraban); o clique avisa "Em breve", igual à origem. |
| Esconder rotas do perfil (`/workspaces`, `/personas`, `/settings`…) | O perfil muda a **navegação visível**, não a autorização. As URLs seguem acessíveis e continuam gated pelas flags atuais. |
| UI de admin para ligar `demo_febraban` | Fica como P3; para o demo a flag é gravada direto no registro do usuário. |
| Backend do catálogo, motor de squads, triagem | Nada muda no backend além do valor da flag. |

---

## User Stories

### P1: Perfil demo-febraban como gate único ⭐ MVP

**User Story**: Como admin da MJV, quero ligar o perfil `demo-febraban` para uma
conta específica, para que essa conta veja a experiência do demo sem afetar
ninguém mais.

**Why P1**: É o gate do qual as outras duas histórias dependem. Sem ele, o porte
vira alteração global.

**Acceptance Criteria**:

1. WHEN o front resolve as features do usuário THEN o sistema SHALL reconhecer a
   chave `demo_febraban` como `FeatureKey` válida (`AuthProvider.tsx`).
2. WHEN a chave `demo_febraban` está ausente do mapa `featureFlags` THEN o
   sistema SHALL resolvê-la como **desligada** (a chave NÃO entra em `DEFAULT_ON`
   — o default-on do `useCanUseFeature` a ligaria para todo mundo).
3. WHEN o perfil está desligado THEN a aplicação SHALL renderizar exatamente o
   shell atual: `AppSidebarMVP` e home sem o bloco de sugestões.
4. WHEN um usuário `mjv-*` troca o cliente selecionado THEN o sistema SHALL
   reavaliar o perfil a partir das flags recarregadas, sem reload de página.
5. WHEN qualquer parte da UI precisar saber se o perfil está ativo THEN ela SHALL
   consultar uma **fonte única** (helper/hook dedicado), não `useCanUseFeature`
   espalhado por call-site.

**Independent Test**: com a flag ligada e desligada no mesmo usuário, a aplicação
monta shells diferentes; teste de unidade cobre "ausente ⇒ desligado".

---

### P1: Sidebar demo-febraban ⭐ MVP

**User Story**: Como visitante do demo na plataforma, quero uma navegação enxuta
e direta, para chegar ao Squad e às sessões sem passar pela navegação completa
da plataforma.

**Why P1**: É metade do pedido e o que dá identidade ao perfil.

**Acceptance Criteria**:

1. WHEN o perfil está ativo THEN o `AppLayout` SHALL montar
   `AppSidebarDemoFebraban` no lugar de `AppSidebarMVP`, preservando o contrato
   de `collapsible` (`"offcanvas"` em `/canvas` e `/canvas/triage`; `"icon"` nas
   demais).
2. WHEN a sidebar do perfil está expandida THEN ela SHALL exibir, nesta ordem:
   **Novo chat** (→ `/`), **Agents Squads** (→ rota de Squads da biblioteca),
   **Sessões** (→ rota de Sessões da biblioteca) e o grupo **Personas
   Sintéticas** com **Minhas Personas** e **Pesquisas Quali**.
3. WHEN a sidebar precisa de rótulo ou rota das seções da biblioteca THEN ela
   SHALL derivá-los das fontes existentes do Plataform (`LIBRARY_TABS` em
   `library-nav.ts`, `GLOSSARY`) — o febraban importa `SQUADS_TAB`,
   `SESSIONS_TAB` e `GLOSSARY.AI_SQUADS`, que **não existem** aqui.
4. WHEN o usuário está em qualquer rota sob `/canvas/library` que não seja a de
   Sessões THEN o item de Squads SHALL aparecer como ativo; WHEN está na rota de
   Sessões THEN só o item Sessões SHALL aparecer como ativo.
5. WHEN o usuário toca em **Minhas Personas** ou **Pesquisas Quali** THEN o
   sistema SHALL abrir a URL externa configurada em nova aba com `noopener`; WHEN
   a URL é `null` THEN SHALL exibir o toast "Em breve" e não navegar.
6. WHEN a sidebar está colapsada (desktop) THEN ela SHALL exibir apenas o rail
   com o logo, que reabre o painel ao toque, e SHALL esconder os grupos de
   navegação; WHEN expandida THEN o cabeçalho SHALL trazer o logo (clicável, vai
   para `/`) e o botão de fechar.
7. WHEN a sidebar do perfil renderiza o rodapé THEN ele SHALL conter o
   `ThemeToggle` **e** o `UserMenu` (ver decisão D-05: o Plataform exige login;
   sem o menu não há como sair da conta).
8. WHEN o usuário navega por um item com a sidebar expandida THEN ela SHALL
   fechar em seguida (comportamento da origem).

**Independent Test**: com a flag ligada, a sidebar renderiza os 5 itens e nenhum
card de Espaços/Clientes; clicar em "Pesquisas Quali" mostra o toast e não
navega.

---

### P1: Componente de desafio na home do perfil ⭐ MVP

**User Story**: Como visitante do demo, quero sugestões de desafio prontas abaixo
do campo de prompt, para começar uma sessão sem precisar redigir o desafio.

**Why P1**: É a outra metade do pedido e o gatilho de entrada da demonstração.

**Acceptance Criteria**:

1. WHEN o perfil está ativo THEN a `HomeView` SHALL renderizar o
   `ChallengeSuggestions` logo abaixo do `PromptBar`; WHEN desligado THEN o bloco
   SHALL estar ausente do DOM.
2. WHEN a home carrega THEN o accordion SHALL estar **fechado**, exibindo só o
   gatilho "Me sugira um desafio".
3. WHEN o usuário abre o accordion THEN o sistema SHALL exibir os chips de tema
   (primeiro tema selecionado) e os 3 cards do tema ativo.
4. WHEN o usuário escolhe outro tema THEN o sistema SHALL trocar o trio de cards
   pelos desafios daquele tema.
5. WHEN o usuário toca num card THEN o sistema SHALL preencher o `PromptBar` com
   o `prompt` do desafio, **sem enviar** — o envio continua explícito.
6. WHEN os desafios são definidos THEN eles SHALL vir do `challenge-suggestions.ts`
   portado do febraban (2 temas × 3 desafios), como dado estático.

**Independent Test**: abrir a home com a flag ligada, expandir o accordion,
trocar o tema e clicar num card — o texto aparece no campo de prompt e nada é
submetido.

---

### P2: Ligar a flag para a conta do demo

**User Story**: Como operador do demo, quero que a flag `demo_febraban` seja
gravada na conta escolhida, para que o perfil apareça no ambiente alvo.

**Why P2**: O front é demonstrável com a flag mockada; ligar a conta real é o
passo de UAT/ambiente.

**Acceptance Criteria**:

1. WHEN a flag `demo_febraban` é gravada no registro do usuário (ou do
   `mjv-assignment` do cliente) THEN `resolveUserFeatureFlags` SHALL devolvê-la
   no mapa `featureFlags` do `/me`, sem migração de schema (o modelo
   `{ name, enable }[]` já é livre).
2. WHEN a flag não é gravada em nenhuma conta THEN nenhum usuário SHALL ver o
   perfil.

**Independent Test**: gravar a flag numa conta de teste, logar e ver o shell do
perfil; retirar a flag e ver o shell padrão.

---

### P3: Toggle do perfil na tela de gestão de membros

**User Story**: Como admin, quero ligar/desligar o perfil pela UI de features do
membro, para não depender de escrita direta no banco.

**Acceptance Criteria**:

1. WHEN o admin abre o painel de features de um membro THEN o sistema SHALL
   exibir o perfil `demo-febraban` como item revogável no `FeatureToggleMatrix`.

---

## Edge Cases

- WHEN o usuário não está autenticado (`user === null`) THEN o perfil SHALL ser
  falso — `useCanUseFeature` já devolve `false` sem usuário.
- WHEN `mjv-*` está **sem cliente selecionado** THEN o perfil SHALL seguir a
  resolução padrão do backend (flags baseline do próprio usuário); a regra
  especial de `workspaces` (negada sem cliente) **não** se aplica a esta chave.
- WHEN o perfil está ativo e o usuário acessa `/workspaces` ou `/personas` por
  URL direta THEN a página SHALL abrir normalmente (o perfil muda navegação, não
  autorização) — a sidebar apenas não oferece o caminho.
- WHEN o perfil está ativo em viewport mobile THEN a sidebar SHALL abrir pelo
  hambúrguer do `AppLayout` como hoje (o `isCollapsed` do perfil é
  `!isMobile && state === "collapsed"`).
- WHEN o backend devolve `featureFlags` sem a chave (ambiente antigo) THEN o
  front SHALL tratar como desligado, sem erro nem log ruidoso.
- WHEN o `PromptBar` já tem texto digitado e o usuário toca num card THEN o texto
  SHALL ser substituído pelo desafio (comportamento do `setText` da origem).
- WHEN um tema não tiver 3 sugestões THEN o grid SHALL renderizar as que
  existirem, sem quebrar o layout.

---

## Requirement Traceability

| Requirement ID | Story | Task | Status |
| --- | --- | --- | --- |
| DFEB-01 | P1: Perfil como gate — `FeatureKey demo_febraban` | T1 | ✅ Verified |
| DFEB-02 | P1: Perfil como gate — default-off (fora de `DEFAULT_ON`) | T1, T9 | ✅ Verified |
| DFEB-03 | P1: Perfil como gate — flag off ⇒ shell atual intacto | T7, T8 | ✅ Verified |
| DFEB-04 | P1: Perfil como gate — reavaliação ao trocar de cliente | T1 | ✅ Verified |
| DFEB-05 | P1: Perfil como gate — fonte única de consulta do perfil | T1 | ✅ Verified |
| DFEB-06 | P1: Sidebar — `AppLayout` escolhe a sidebar e preserva `collapsible` | T8 | ✅ Verified |
| DFEB-07 | P1: Sidebar — itens, ordem e destinos | T6 | ✅ Verified |
| DFEB-08 | P1: Sidebar — rótulos/rotas de `LIBRARY_TABS` + `GLOSSARY` | T6 | ✅ Verified |
| DFEB-09 | P1: Sidebar — item ativo por pathname (Squads × Sessões) | T6 | ✅ Verified |
| DFEB-10 | P1: Sidebar — links externos + toast "Em breve" | T6 | ✅ Verified |
| DFEB-11 | P1: Sidebar — estados colapsado/expandido do cabeçalho | T6 | ✅ Verified |
| DFEB-12 | P1: Sidebar — rodapé com `ThemeToggle` + `UserMenu` | T3, T6 | ✅ Verified |
| DFEB-13 | P1: Sidebar — fecha após navegar | T6 | ✅ Verified |
| DFEB-14 | P1: Desafio — monta só com o perfil ativo | T7 | ✅ Verified |
| DFEB-15 | P1: Desafio — accordion fechado por padrão | T5 | ✅ Verified |
| DFEB-16 | P1: Desafio — chips de tema trocam o trio de cards | T2, T5 | ✅ Verified |
| DFEB-17 | P1: Desafio — card preenche o `PromptBar` sem enviar | T5, T7 | ✅ Verified |
| DFEB-18 | P1: Desafio — `CHALLENGE_THEMES` portado do febraban | T4 | ✅ Verified |
| DFEB-19 | P2: Flag gravada retorna no `/me` sem migração | T9 | ✅ Verified |
| DFEB-20 | P3: Toggle no `FeatureToggleMatrix` | T10 | Pending — decisão do `toolKey` |

**Cobertura:** 20 requisitos, 20 mapeados para tasks. 19 verificados por teste (T1–T9); DFEB-20 (P3) pendente.

---

## Inventário do porte (levantado na Specify)

Fonte: `aira-demo-febraban/frontend` → alvo: `Plataform/apps/web`.

**Portar (não existem no alvo):**

| Origem | Alvo sugerido | Observação |
| --- | --- | --- |
| `src/features/home/ChallengeSuggestions.tsx` | mesma rota | usa `accordion` (existe no `@aira/ui` do alvo) e `PillToggleGroup` |
| `src/features/home/challenge-suggestions.ts` | mesma rota | 88 linhas, 2 temas × 3 desafios |
| `src/components/shared/PillToggleGroup.tsx` | mesma rota | usa `cn` e `Badge size="2xs"` — ambos existem no alvo |
| `src/components/shared/ThemeToggle.tsx` | mesma rota | usa `toggle-icon` (existe) e `useTheme` (`isDarkMode`/`toggleTheme` existem) |
| `src/components/shared/AppSidebarMVP.tsx` | `AppSidebarDemoFebraban.tsx` | porte com adaptação (DFEB-08) |

**Já existe no alvo (reusar, não duplicar):** `accordion`, `toggle-icon`,
`badge`, `sidebar`, `sonner`/`toast`, `AiraLogo`, `UserMenu`, `PromptBar` +
`PromptBarHandle`, `cn`, `useTheme`, `useCanUseFeature`, `LIBRARY_TABS`,
`GLOSSARY`.

**Divergências que quebram um porte literal:**

- `SQUADS_TAB` / `SESSIONS_TAB` (febraban) → no alvo é `LIBRARY_TABS[]`.
- Rotas: febraban usa `/canvas/squads/*`; o alvo registra `/canvas/library/*`
  (`App.tsx:132-135`). Apontar para o segmento errado cai no catch-all `→ /`.
- `GLOSSARY.AI_SQUADS` (febraban) → `GLOSSARY.AGENTS_SQUADS` no alvo.
- `select-squad.ts` não existe no alvo (triagem é do backend).

---

## Success Criteria

- [ ] Com a flag desligada, a suíte atual de `apps/web` passa sem alteração de
      snapshot/comportamento, e `AppSidebarMVP.test.tsx` e `HomeView.test.tsx`
      seguem verdes sem edição.
- [ ] Com a flag ligada, o usuário chega da home ao canvas em ≤ 2 toques usando
      um desafio sugerido (abrir accordion → tocar no card → enviar).
- [ ] Nenhum item da sidebar do perfil leva ao catch-all `→ /` (todos os destinos
      casam com rotas registradas em `App.tsx`).
- [ ] `AppSidebarMVP.tsx` e o `HomeView` dos demais perfis não sofrem mudança de
      comportamento (o diff em `HomeView.tsx` é um único bloco condicional).
- [ ] `pnpm --filter web typecheck` e `pnpm --filter web test` verdes.
