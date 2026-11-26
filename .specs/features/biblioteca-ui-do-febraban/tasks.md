# Biblioteca: UI do aira-demo-febraban — tasks

Refs: [spec.md](./spec.md) · [design.md](./design.md)
Origem do porte: `/Users/user/Projetos/Aira/aira-demo-febraban/frontend/src`
Alvo: `Plataform/apps/web/src`

**Gate padrão de toda task** (salvo indicação própria):

```bash
cd apps/web && pnpm exec tsc --noEmit
cd apps/web && pnpm exec vitest run --testTimeout=30000 <arquivos da task>
```

⚠️ `--testTimeout=30000` não é opcional: com o default de 5s a suíte do web
reprova 4–6 testes por timeout e o vermelho é ambiental, não regressão.

---

## Onda 1 — Aside (R-01, R-02)

### T1 — Anatomia do `LibraryAside`
- **What**: alvo de toque e destaque do item ativo no padrão do febraban.
- **Where**: `src/features/aira-squad/library/LibraryAside.tsx`
- **Depends on**: —
- **Reuses**: o `LibraryAside.tsx` do febraban como referência de classes.
- **Done when**:
  - item: `h-10 items-center gap-2.5 px-2` (era `py-1.5 gap-2`); ícone `size-5`
  - largura interna `w-[200px]` no `<aside>` e no `ScrollArea` (era `192`)
  - ativo: `text-accent-foreground` **sem** `font-medium`
  - colapsado segue `w-12` e o ícone não muda de posição x/y
- **Tests**: `LibraryAside.test.tsx` — asserção de classe no item ativo provando
  que o peso da fonte **não** muda entre ativo e inativo.
- **Gate**: padrão sobre `LibraryAside.test.tsx`.

### T2 — Lista de seções por perfil
- **What**: `tabs` opcional no `LibraryAside`; `onHome` ausente ⇒ rótulo inerte.
- **Where**: `LibraryAside.tsx`, `LibraryView.tsx`
- **Depends on**: T1
- **Reuses**: `useIsDemoFebraban()` de `providers/demo-profile.ts` (fonte única
  da onda anterior — não chamar `useCanUseFeature` com a string solta).
- **Done when**:
  - `LibraryAside` aceita `tabs?: LibraryTabDef[]`, default `LIBRARY_TABS`
  - sem `onHome`, o rótulo do grupo renderiza `<span>`, não `<button>`
  - `LibraryView` passa `LIBRARY_TABS.filter(t => t.id !== "activity")` e omite
    `onHome` **só** quando `useIsDemoFebraban()` é `true`
  - `hideAside = isDemo && activeTab === "activity"` ⇒ `sidebar={null}` e
    `collapsible={false}`
- **Tests**: `LibraryAside.test.tsx` + `LibraryView.test.tsx`
  - ⭐ **flag desligada ⇒ o item "Sessões" está no aside** (R-02; sem ele a
    página fica sem caminho de navegação — a `AppSidebarMVP` só aponta para
    `/canvas/library`)
  - flag ligada ⇒ 3 itens, sem "Sessões", rótulo não é botão
  - flag ligada + rota de Sessões ⇒ aside não montado
- **Gate**: padrão sobre os dois arquivos de teste.

---

## Onda 2 — Sessões (R-07, R-08, R-09, R-10)

### T3 [P] — `formatWhen` relativo
- **What**: hoje / ontem / há N dias / DD/MM/AA.
- **Where**: `src/features/aira-squad/library/SquadSessionsActivity.tsx`
- **Depends on**: —
- **Reuses**: `formatWhen` do febraban (linhas 82-95 de lá), literal.
- **Done when**: os 4 formatos saem corretos e data inválida devolve o ISO.
- **Tests**: `SquadSessionsActivity.*.test.tsx` — 4 casos de formato + inválida.
  ⚠️ Datas fixas relativas a um `vi.setSystemTime`, nunca a `new Date()` do teste.
- **Gate**: padrão sobre `SquadSessionsActivity.*.test.tsx`.

### T4 [P] — Bloco de status em sentence case
- **What**: status acima do rodapé, "Erro na execução"/"Interrompido"/"Em andamento".
- **Where**: `SquadSessionsActivity.tsx`
- **Depends on**: —
- **Done when**:
  - rodapé volta ao `flex w-full flex-col gap-1.5`; badge + data na linha de baixo
  - status `done` não renderiza bloco algum
  - ⭐ o subtítulo `prettyRecipe(s.recipe)` do web **permanece** (D-02)
- **Tests**: um caso por status + asserção de que `prettyRecipe` segue na tela.
- **Gate**: padrão sobre `SquadSessionsActivity.*.test.tsx`.

### T5 — Export de log de auditoria (desligado)
- **What**: item de menu atrás de `VITE_AUDIT_EXPORT`, default-off.
- **Where**: `src/lib/env.ts`, `src/features/aira-squad/lib/squad-engine.ts`,
  `SquadSessionsActivity.tsx`
- **Depends on**: T4 (mesmo componente)
- **Reuses**: `apiFetch` + `token` no padrão de `listSquadSessions`
  (`squad-engine.ts:857`) — **não** o `engineFetch` sem auth da origem.
- **Done when**:
  - `AUDIT_EXPORT: boolean = import.meta.env.VITE_AUDIT_EXPORT === '1'`
  - `getSessionLog(sessionId, token)` → `GET /squad/sessions/<id>/logs.md`
  - `triggerDownload` local (cópia do febraban, como lá)
  - falha de rede ⇒ toast, nunca exceção não tratada
  - ⚠️ comentário no código apontando que a rota **não existe** no
    `api-ai-squad` e que ligar a env antes disso produz 404
- **Tests**: ⭐ **env ausente ⇒ item não renderiza** (default-off, provado por
  mutação: forçar o default a `true` tem de reprovar) + caminho de erro.
- **Gate**: padrão sobre `SquadSessionsActivity.*.test.tsx` e `squad-engine.test.ts`.

---

## Onda 3 — Avatares (R-11, R-12, R-13)

### T6 [P] — Avatar do expert de parcerias
- **What**: copiar os 2 arquivos ausentes.
- **Where**: `apps/web/public/assets/experts-aira-squad/webp/`
- **Depends on**: —
- **Done when**: `webp/avatars/especialista-em-parcerias-e-ecossistema-avatar.webp`
  e `webp/especialista-em-parcerias-e-ecossistema.webp` existem e conferem
  byte a byte com a origem (`cmp`).
- **Tests**: — (asset). Verificação por `cmp` registrada no commit.
- **Gate**: `cmp` limpo nos 2 arquivos.

### T7 [P] — `NAME_ALIASES` em `expert-avatar.ts`
- **What**: resolver avatar pelos apelidos que o motor emite.
- **Where**: `src/features/aira-squad/lib/expert-avatar.ts`
- **Depends on**: —
- **Reuses**: bloco `NAME_ALIASES` + `AVATAR_BY_ID` do febraban, literal.
- **Done when**: os 5 apelidos resolvem; alias para id inexistente é ignorado
  sem lançar; nada que já resolvia muda de resultado.
- **Tests**: `expert-avatar.test.ts` (**criar** — o web não tem; o febraban tem
  e serve de base) — um caso por alias + alias órfão + não-regressão de um nome
  canônico.
- **Gate**: padrão sobre `expert-avatar.test.ts`.

### T8 — Purga dos 32 assets órfãos
- **What**: remover `e08-*` … `e23-*` de `public/assets/experts-aira-squad/`.
- **Where**: `apps/web/public/assets/experts-aira-squad/webp/` e `webp/avatars/`
- **Depends on**: T6, T7 (evita apagar e copiar no mesmo passo cego)
- **Done when**:
  - a verificação é **refeita** antes do `git rm`: zero hits em `src/`, zero nas
    entradas `avatarUrl` do mock, zero no corpus/backend
  - 32 arquivos removidos; `find public -name 'e0*' -o -name 'e1*' -o -name 'e2*'`
    não casa nada
- **Tests**: — (asset). A verificação vai no corpo do commit.
- **Gate**: `pnpm exec vitest run --testTimeout=30000 src/features/aira-squad`
  verde (nenhuma suíte referencia os removidos).

---

## Onda 4 — Conhecimento (R-03 … R-07)

### T9 — Portar `KnowledgeExplorer`
- **What**: trazer o explorer (973 linhas) + `KnowledgeLinkField` (63).
- **Where**: `src/features/knowledge/KnowledgeExplorer.tsx`,
  `KnowledgeLinkField.tsx` (+ os testes de origem)
- **Depends on**: —
- **Reuses**: tudo que o explorer importa **já existe** no web —
  `knowledge-nav.ts`, `KnowledgeDocCard`, `KnowledgeDocPanel`,
  `MOCK_KNOWLEDGE_DOCS`, `useFileDropZone`, `ArtifactTree`.
- **Done when**:
  - os dois arquivos compilam sem ajuste de import
  - ⭐ `knowledge-nav.ts` **não** é alterado — R-07 mantém `category: string`;
    o alias `KnowledgeCategory` do febraban é o mesmo tipo com outro nome e
    mexer nele atinge o `AttachmentMenu`, que já consome esse módulo
  - `KnowledgeExplorer.test.tsx` e `knowledge-nav.test.ts` portados
- **Tests**: as suítes de origem, adaptadas ao que divergir.
- **Gate**: padrão sobre `src/features/knowledge`.

### T10 — Rota e montagem da seção
- **What**: `/canvas/library/knowledge` viva.
- **Where**: `src/App.tsx`, `src/features/aira-squad/library/library-nav.ts`,
  `LibraryView.tsx`
- **Depends on**: T9, T2
- **Done when**:
  - `LibraryTab` ganha `"knowledge"`; entrada em `LIBRARY_TABS` com ícone
    `LibraryBig` e path `/canvas/library/knowledge`
  - ⚠️ o path é **`/canvas/library/knowledge`**, não o `/canvas/squads/...` da
    origem: rota não registrada cai no catch-all do `App.tsx` e devolve o
    usuário para `/` **sem erro nenhum**
  - `<Route path="canvas/library/knowledge" element={<LibraryView />} />`
  - `renderSection()` monta o `KnowledgeExplorer` no ramo novo
- **Tests**: `library-nav.test.ts` (⭐ todo `path` de `LIBRARY_TABS` casa uma
  `<Route>` registrada) + `canvas-routes.test.tsx`.
- **Gate**: padrão sobre `library-nav.test.ts` e `canvas-routes.test.tsx`.

### T11 — Header da seção + vínculo reverso
- **What**: busca e "Enviar arquivo" no header; chips "Usado por".
- **Where**: `LibraryView.tsx`
- **Depends on**: T10
- **Done when**:
  - ramo `knowledge` do `renderHeader()`: `Input type="search"` com aria-label
    "Buscar na biblioteca" + botão "Enviar arquivo" (`ml-auto`) disparando o
    `knowledgeUploadRef`
  - `knowledgeUsedBy(docId)` varre **`squads` E `librarySquads`** e `experts` —
    ⭐ o web tem duas coleções de squads (mock + corpus); varrer só uma esconde
    o vínculo dos squads do corpus
  - `KnowledgeLinkField` ligado em `ExpertFormDialog` e `SquadFormDialog`
- **Tests**: `LibraryView.test.tsx` — busca filtra; doc vinculado a um squad do
  corpus aparece em "Usado por".
- **Gate**: padrão sobre `LibraryView.test.tsx`.

---

## Onda 5 — Verificação (R-14)

### T12 — Comparação de Perfis e detalhe de Perfil
- **What**: provar (ou refutar) que não resta divergência visual nessas páginas.
- **Where**: `.specs/features/biblioteca-ui-do-febraban/verificacao-perfis.md`
- **Depends on**: T1–T11
- **Done when**:
  - as duas bases sobem lado a lado; Perfis e detalhe comparados nas 3 tabs
  - toda divergência encontrada é **registrada**, não corrigida em silêncio
  - ⭐ o relatório confirma que os acordeões **firmográficos B2B** do web
    seguem na tela (o febraban só tem o demográfico — perdê-los é a regressão
    mais provável desta feature)
- **Tests**: — (UAT visual)
- **Gate**: relatório escrito e revisado com o usuário.

### T13 — Gate final ✅
- **What**: suíte inteira do web + typecheck.
- **Depends on**: T12
- **Resultado**:

  | Momento | Arquivos | Testes | Falhas |
  | --- | --- | --- | --- |
  | Baseline (antes da onda 1) | 256 | 2886 | **0** |
  | Depois da onda 5 | 260 | 2954 | **0** |

  `pnpm exec tsc --noEmit` limpo nos dois momentos. A baseline foi MEDIDA nesta
  sessão, não lida da memória — a anotação anterior (250/2851) estava
  desatualizada e teria mascarado quatro suítes.

---

## Dependências

```
T1 ──▶ T2 ──────────────┐
                        ├──▶ T10 ──▶ T11 ──▶ T12 ──▶ T13
T9 ─────────────────────┘             ▲
                                      │
T3 [P] ─┐                             │
T4 ─────┼──▶ T5 ──────────────────────┤
        │                             │
T6 [P] ─┼──▶ T8 ──────────────────────┘
T7 [P] ─┘
```

Paralelizáveis desde já: **T3, T6, T7, T9** (arquivos disjuntos).
T4 e T5 tocam o mesmo componente que T3 — sequenciar.

## Status

| Task | Status |
| --- | --- |
| T1 | ✅ concluída |
| T2 | ✅ concluída |
| T3 | ✅ concluída |
| T4 | ✅ concluída |
| T5 | ✅ concluída |
| T6 | ✅ concluída |
| T7 | ✅ concluída |
| T8 | ✅ concluída |
| T9 | ✅ concluída |
| T10 | ✅ concluída |
| T11 | ✅ concluída |
| T12 | ✅ concluída |
| T13 | ✅ concluída |
