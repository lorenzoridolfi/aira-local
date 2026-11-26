# Biblioteca: UI do aira-demo-febraban no apps/web — especificação

## Problem Statement

O `aira-demo-febraban` (totem da Febraban Tech) é um fork do frontend que, no
preparo do evento, ganhou acabamento na **biblioteca do Squads** que a
plataforma não recebeu: um aside secundário com alvo de toque maior e uma quarta
seção (Conhecimento), datas relativas e rótulos de status legíveis nos cards de
sessão, e um expert novo com ilustração. A [onda anterior](../perfil-demo-febraban/spec.md)
trouxe a **sidebar primária** e a home do demo; esta onda traz o que ficou
dentro da biblioteca.

O ponto de partida **não** é simétrico, e essa é a principal descoberta desta
spec: em vários dos arquivos citados no pedido o `apps/web` está **à frente** do
febraban, não atrás. A tabela abaixo é o levantamento real, arquivo a arquivo:

| Arquivo | Quem está à frente | Natureza da diferença |
| --- | --- | --- |
| `library/LibraryAside.tsx` | **febraban** | Anatomia: h-10/size-5, w-200px, ativo só por cor; 4ª seção (Conhecimento) |
| `library/library-nav.ts` | ambos | febraban tem `knowledge` + filtros de categoria; web tem as rotas `/canvas/library/*` corretas |
| `library/SquadSessionsActivity.tsx` | **febraban** (UI) / **web** (dados) | febraban: data relativa, status em sentence case, export de log. web: token de auth, rota de sessão por URL, `prettyRecipe`, correções de a11y |
| `library/LibrarySessions.tsx` | **web** | web mostra a descrição da skill no card |
| `components/ExpertsExplorer.tsx` | **web** | Diff é **100% refatoração** (extração de renderers p/ complexidade cognitiva). **Zero diferença visual.** |
| `components/ExpertCard.tsx` | — | **Byte-idêntico** nos dois |
| `components/PersonaProfilePreview.tsx` | — | **Byte-idêntico** nos dois |
| `components/ExpertsExplorerPanel.tsx` | **web** | Só documentação de props reservadas |
| `shared/PersonaProfileSections.tsx` | **web** | web tem `PersonaCoreDataAccordions` (demográfico **+ firmográfico B2B**); febraban só demográfico |
| `lib/expert-avatar.ts` | **febraban** | `NAME_ALIASES`: resolve avatar por apelido emitido pelo motor |
| `public/assets/experts-aira-squad/**` | — | **96 arquivos byte-idênticos.** Faltam 2 no web; sobram 32 órfãos |

Consequência: "atualizar os componentes de Perfis e do detalhe de Perfil" **não
é** copiar os arquivos do febraban — isso regrediria a plataforma. O que
realmente falta nessas duas páginas é o acabamento do aside e a resolução de
avatares; está registrado como tal abaixo.

## Goals

- [ ] Aside da biblioteca com a anatomia do febraban em **todos os perfis**,
      sem tornar a página de Sessões inalcançável para o perfil padrão.
- [ ] Seção **Conhecimento** viva na biblioteca (`/canvas/library/knowledge`),
      com árvore de pastas, busca, upload e vínculo reverso "Usado por".
- [ ] Cards de sessão com data relativa e status em sentence case, e o item
      "Baixar log de auditoria" atrás de env.
- [ ] Avatares fechados: o expert de parcerias ganha ilustração, os apelidos do
      motor resolvem, e os 32 arquivos órfãos saem do bundle.
- [ ] Zero regressão de dados, auth ou rota — a regra do merge é **visual do
      febraban, lógica do web** (D-02).

## Out of Scope

| Item | Motivo |
| --- | --- |
| Copiar `ExpertsExplorer.tsx`, `ExpertCard.tsx`, `PersonaProfilePreview.tsx`, `PersonaProfileSections.tsx` do febraban | São idênticos ou o web está à frente. Copiar apagaria os acordeões firmográficos B2B e as extrações que fecharam a complexidade cognitiva no Sonar. |
| Trocar `useLibraryProfiles`/`useSquadCatalog`/`useLibrarySquads` por `MOCK_EXPERTS`/`MOCK_SQUADS` | D-02. O febraban é mock-first por ser demo offline; a aba Perfis do web serve os 22 agentes do corpus pelo backend. |
| Trocar as rotas `/canvas/<id>/<aba>` pelo `?squadSessionId=` do febraban | D-02. A sessão endereçável por URL é entrega fechada (`canvas-sessao-na-url`). |
| Filtros de categoria na vitrine de Squads (`SQUAD_CATEGORY_FILTERS`) | Existe só no febraban e não foi pedido. A página de Squads não está no escopo. |
| Remover a home da biblioteca (`LibraryOverview`) para o perfil padrão | O febraban não tem home porque a rota-base dele já é Squads. No web `/canvas/library` renderiza o Overview e é o destino do item da `AppSidebarMVP`. |
| Backend para os docs de Conhecimento | O febraban é mock-first (`MOCK_KNOWLEDGE_DOCS`, CRUD em memória) e o web já tem o mesmo mock. Persistir é outro trabalho. |
| Ligar a flag `demo_febraban` em alguma conta | Segue pendente da onda anterior (ver `perfil-demo-febraban/README-operacao.md`). |

---

## User Stories

### P1: Aside da biblioteca com a anatomia do febraban ⭐ MVP

**User Story**: Como usuário da biblioteca do Squads, quero um aside com alvos
de toque maiores e navegação mais limpa, para alcançar as seções com um toque
tanto no totem quanto no desktop.

**Why P1**: É o pedido explícito ("carregar o sidebar do febraban ao clicar em
AI Squads") e o suporte da nova seção Conhecimento.

**Acceptance Criteria**:

1. WHEN o aside da biblioteca renderiza THEN cada item SHALL ter altura `h-10`
   e ícone `size-5` (hoje `py-1.5` / `size-4`), e a largura interna SHALL ser
   `w-[200px]` (hoje `w-[192px]`), tanto expandido quanto no rail colapsado.
2. WHEN um item está ativo THEN ele SHALL ser destacado **só pela cor**
   (`text-accent-foreground`), sem alterar o peso da fonte — hoje o web também
   aplica `font-medium`, e a troca de peso desloca os itens vizinhos.
3. WHEN o perfil `demo_febraban` está **desligado** THEN o aside SHALL listar
   **Squads, Perfis, Conhecimento e Sessões**, e o rótulo do grupo SHALL seguir
   sendo o botão de volta para a home da biblioteca.
4. WHEN o perfil `demo_febraban` está **ligado** THEN o aside SHALL listar
   **Squads, Perfis e Conhecimento** (sem Sessões, que é item da sidebar
   primária do perfil) e o rótulo do grupo SHALL ser texto inerte, sem `onHome`.
5. WHEN o usuário está na rota de Sessões THEN o aside SHALL continuar montado
   para o perfil padrão (é uma seção da biblioteca ali) e SHALL ser omitido no
   perfil demo (`sidebar={null}`, `collapsible={false}`), como na origem.

**Independent Test**: com a flag ligada e desligada, o aside monta listas
diferentes; teste de unidade prova que **Sessões não some no perfil padrão** —
sem entrada correspondente na `AppSidebarMVP`, sumir ali tornaria a página
inalcançável pela navegação.

**⚠️ Nota de risco**: o critério 3 existe porque a `AppSidebarMVP` só aponta
para `/canvas/library` (verificado: `AppSidebarMVP.tsx:405`). Portar o aside do
febraban literalmente — que não tem Sessões — deixaria a página órfã para todos
os perfis não-demo.

---

### P1: Seção Conhecimento na biblioteca ⭐ MVP

**User Story**: Como curador da biblioteca, quero uma seção de Conhecimento com
os documentos que alimentam agentes e tasks, para gerenciá-los sem sair do
Squads.

**Why P1**: Foi a escolha explícita ao decidir o aside (D-01). Sem ela o quarto
item do aside não teria destino.

**Acceptance Criteria**:

1. WHEN o usuário navega para `/canvas/library/knowledge` THEN o `App.tsx`
   SHALL registrar a rota e o `LibraryView` SHALL montar o `KnowledgeExplorer`.
2. WHEN a seção Conhecimento está ativa THEN o header da biblioteca SHALL
   exibir, no lugar das tabs, um campo de busca (`type="search"`, aria-label
   "Buscar na biblioteca") e o botão "Enviar arquivo" alinhado à direita.
3. WHEN o usuário digita na busca THEN o explorer SHALL filtrar por nome,
   descrição ou tag, sem recarregar a árvore de pastas.
4. WHEN um documento é aberto THEN o painel SHALL exibir os chips "Usado por"
   com os nomes dos squads e experts cujo `knowledgeIds` contém aquele doc.
5. WHEN o usuário exclui um documento vinculado THEN o sistema SHALL avisar
   quais squads/experts o usam antes de confirmar.
6. WHEN o formulário de expert ou de squad é aberto THEN ele SHALL oferecer o
   campo de vínculo de conhecimento (`KnowledgeLinkField`) — sem ele o "Usado
   por" do critério 4 nunca sai de vazio.
7. WHEN a `KnowledgeCategory` é referenciada THEN o web SHALL manter seu `string`
   atual — o alias do febraban é o mesmo tipo com outro nome, e trocá-lo mexeria
   em `knowledge-nav.ts`, que já é consumido pelo `AttachmentMenu`.

**Independent Test**: navegar até a seção, buscar um termo, abrir um doc e ver
os chips; vincular um doc num expert e ver o nome dele aparecer no "Usado por".

---

### P1: Cards de sessão legíveis ⭐ MVP

**User Story**: Como usuário da página de Sessões, quero ver quando cada sessão
rodou em linguagem natural e o status por extenso, para varrer a lista sem
decodificar carimbos de data.

**Why P1**: É a única das três páginas citadas com divergência visual real.

**Acceptance Criteria**:

1. WHEN o card exibe a data de criação THEN ele SHALL formatar: `hoje às HH:MM`
   para hoje, `ontem às HH:MM` para ontem, `há N dias` para menos de 7 dias, e
   `DD/MM/AA` a partir daí — no lugar do `dateStyle/timeStyle` absoluto atual.
2. WHEN a data recebida é inválida THEN o sistema SHALL devolver a string ISO
   original, sem lançar (comportamento atual preservado).
3. WHEN o status é `error`, `interrupted` ou `running` THEN o card SHALL exibir
   **"Erro na execução"**, **"Interrompido"** ou **"Em andamento"** em bloco
   próprio acima do rodapé, em sentence case — hoje são rótulos minúsculos
   (`erro`, `interrompido`) inline com a data.
4. WHEN o status é `done` THEN nenhum bloco de status SHALL ser renderizado.
5. WHEN a env `VITE_AUDIT_EXPORT` está ligada THEN o menu do card SHALL exibir
   "Baixar log de auditoria", que baixa `logs-<id>.md` via `GET
   /squad/sessions/<id>/logs.md` **pelo gateway, com o `accessToken`** (D-02);
   WHEN a chamada falha THEN SHALL exibir toast de erro e nada mais.
6. WHEN a env está ausente ou desligada THEN o item **não** SHALL aparecer — é
   o default, e é o estado em que a plataforma fica até o motor publicar a rota.
7. WHEN qualquer um desses cards abre uma sessão THEN SHALL continuar navegando
   para `/canvas/<id>/<aba>` com `initialSessionTab`, e as chamadas de
   rename/delete/list SHALL continuar passando o `accessToken` (D-02).

**Independent Test**: sessões com created de hoje, ontem, 3 dias e 30 dias
rendem quatro formatos distintos; a suíte cobre o default-off da env.

**⚠️ Bloqueio parcial do critério 5 — o backend não tem a rota.** O
`api-ai-squad` expõe `POST/GET/PATCH/DELETE /sessions`, `/stream`, `/chat`,
`/approve` e `/hitl` — **não existe** `/sessions/{sid}/logs.md`
(`src/routes/sessions.py`). O febraban conversa com outro motor (o do demo), que
tem a rota atrás de `CREW_AUDIT_LOG=1`. Consequência: o item de menu é entregue
**inerte por construção** — o default-off da env (critério 6) é o que impede um
404 chegar ao usuário. Ligar `VITE_AUDIT_EXPORT=1` antes de o motor publicar a
rota produz erro; isso está travado por teste e anotado no código. Publicar a
rota no `api-ai-squad` é trabalho de backend, fora desta spec.

---

### P2: Avatares fechados

**User Story**: Como leitor de um readout ou do detalhe de um perfil, quero ver
a ilustração oficial de todo agente que tem uma, para não cair nas iniciais em
membros que o motor nomeia de forma mais ampla que o catálogo.

**Why P2**: Não bloqueia as demais histórias, mas é o que resta de concreto no
pedido "atualize todos os avatars" — as imagens em si já estão sincronizadas.

**Acceptance Criteria**:

1. WHEN o catálogo referencia `especialista-em-parcerias-e-ecossistema` THEN os
   dois arquivos (`webp/avatars/<slug>-avatar.webp` e `webp/<slug>.webp`) SHALL
   existir em `apps/web/public/assets/experts-aira-squad/` — são os **únicos 2**
   presentes no febraban e ausentes no web.
2. WHEN o motor emite um membro com nome que não bate com o `name` do catálogo
   (`Regulador / Compliance`, `Facilitador`, `Facilitador Estratégico`,
   `Coordenador do Comitê`, `Coordenador da Simulação`) THEN
   `avatarSrcByName` SHALL resolver a ilustração do expert correspondente.
3. WHEN um alias aponta para um id de expert inexistente no catálogo THEN o
   registro SHALL ser ignorado sem lançar (o `if (url)` da origem).
4. WHEN o build empacota `public/assets/experts-aira-squad/` THEN os 32 arquivos
   do catálogo legado `e08-*` … `e23-*` **não** SHALL estar presentes —
   verificado: zero referências em `src/`, nas 48 entradas `avatarUrl` do mock e
   no corpus.
5. WHEN o expert não tem `avatarUrl` THEN o fallback DiceBear atual SHALL
   permanecer inalterado.

**Independent Test**: `avatarSrcByName("Coordenador do Comitê")` devolve a
ilustração do facilitador; `ls public/assets/**/e08-*` não casa nada.

---

### P3: Perfis e detalhe de Perfil — o que de fato muda

**User Story**: Como usuário das páginas de Perfis e do detalhe de Perfil,
quero o mesmo acabamento das demais seções da biblioteca.

**Why P3**: Levantamento mostra que os componentes dessas páginas já estão em
paridade ou à frente do febraban. O que muda nelas é o aside (P1) e a resolução
de avatar (P2) — ambos já cobertos. Esta história existe para **fechar a
verificação**, não para portar código.

**Acceptance Criteria**:

1. WHEN a página de Perfis renderiza THEN ela SHALL exibir o aside novo e as
   três tabs atuais (Experts / Stakeholders / Personas Sintéticas), sem
   alteração no `ExpertsExplorer`.
2. WHEN um perfil é aberto no detalhe THEN o `ExpertCard variant="detail"`
   SHALL renderizar como hoje, e a ilustração de corpo inteiro SHALL resolver
   pelo `expertBodySrc` — inclusive para o expert de parcerias (P2).
3. WHEN uma persona sintética é aberta THEN os acordeões demográfico **e
   firmográfico B2B** do web SHALL permanecer — o febraban só tem o demográfico
   e substituí-lo seria regressão.
4. WHEN a verificação termina THEN qualquer divergência visual remanescente
   entre as duas bases nessas páginas SHALL ser registrada aqui, não corrigida
   em silêncio.

**Independent Test**: comparação lado a lado das duas páginas nas duas bases,
com o resultado anexado a esta spec.

---

## Requirements Traceability

| ID | Requisito | História |
| --- | --- | --- |
| R-01 | Anatomia do aside (h-10, size-5, w-200, ativo só por cor) | P1 aside |
| R-02 | Lista de itens do aside varia por perfil; Sessões preservada no padrão | P1 aside |
| R-03 | Rota + montagem de `/canvas/library/knowledge` | P1 conhecimento |
| R-04 | Header da seção Conhecimento (busca + enviar arquivo) | P1 conhecimento |
| R-05 | `KnowledgeExplorer` portado (árvore, filtro, CRUD em memória) | P1 conhecimento |
| R-06 | `KnowledgeLinkField` nos dialogs de expert e squad | P1 conhecimento |
| R-07 | `formatWhen` relativo com fallback ISO | P1 sessões |
| R-08 | Bloco de status em sentence case | P1 sessões |
| R-09 | Export de log atrás de `VITE_AUDIT_EXPORT`, default-off | P1 sessões |
| R-10 | Preservar auth/rota/`prettyRecipe` nos cards | P1 sessões |
| R-11 | Avatar do expert de parcerias | P2 avatares |
| R-12 | `NAME_ALIASES` em `expert-avatar.ts` | P2 avatares |
| R-13 | Purga dos 32 assets órfãos | P2 avatares |
| R-14 | Verificação documentada de Perfis / detalhe | P3 |

## Decisions

| ID | Decisão | Origem |
| --- | --- | --- |
| D-01 | O aside portado **inclui** a seção Conhecimento | Usuário, 2026-08-12 |
| D-02 | Regra do merge: **visual do febraban, lógica do web** | Usuário, 2026-08-12 |
| D-03 | Os quatro traços de totem valem para **todos os perfis** | Usuário, 2026-08-12 |
| D-04 | Avatares: adicionar o faltante + portar aliases + purgar legados | Usuário, 2026-08-12 |
| D-05 | Sessões permanece no aside do perfil padrão (deriva de D-03 + a lacuna da `AppSidebarMVP`) | Esta spec — **confirmar no gate de tasks** |
