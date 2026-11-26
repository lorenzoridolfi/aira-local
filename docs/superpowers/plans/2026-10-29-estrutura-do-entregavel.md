# Estrutura do entregável (P0 da auditoria de 29/10): plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a combinação de componentes de cada squad passa a ser a **Estrutura do entregável**, com nome próprio, copiada do template ao escolher, gravada de verdade pela aba Entregável e pelo bloco 4, validada no PUT contra os componentes publicados, e com os squads do acervo já migrados.

**Architecture:** o front guarda a estrutura no rascunho do squad (`deliverableNome`, `deliverableCabecalho`, `deliverableTabs`, `deliverableModules`, `deliverableTemplate`) e a grava em `squad_version.deliverable_layout` (`{nome, cabecalho, abas}`) pelo `PUT /squad/v1/squads/{slug}`. O motor valida o formato (regras puras) e a existência de cada componente (`visual_artifact` `category='modulo'` publicado), lista o catálogo de componentes e carrega `generates` nos métodos. Um script migra o acervo.

**Tech Stack:** React 18 + Vite + vitest (`apps/web`), FastAPI + SQLAlchemy + pytest (`apps/api-ai-squad`), Python `uv`.

**Spec:** `D:\Git\aira-v1\.local\planning\v4-contrato-por-modulo\auditoria-entregavel-2026-10-29.md` (§8 P0 e §7 vocabulário) sobre `docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md` (§3.1, §3.4, §4).

Checkout: `D:\Git\aira-v1\aira-plataform`, branch `feat/api-ai-squad-v4-contrato-por-modulo`. Caminhos do front relativos a `apps/web/src/features/aira-squad/`; do motor, a `apps/api-ai-squad/`.

## Global Constraints

- Vocabulário visível (fixado em 29/10): a combinação do squad é **Estrutura** (“Estrutura do entregável”, “Nome da estrutura”, “Salvar estrutura”); **template** é só o ponto de partida da biblioteca; **componente** é a peça; **aba**. Nunca “layout”, “forma”, “readout” ou “headline” em string visível. Toda string nova passa pela skill `aira-ux-writing` (`D:\Git\aira-v1\skills\aira-ux-writing`, `KNOWLEDGE.md` + `knowledge/termos.md` + `knowledge/compor.md`).
- Botão existente muda o efeito, não o nome: “Usar neste squad” continua com esse rótulo e passa a copiar.
- Design system: só `@aira/ui` e tokens; nenhuma cor literal.
- `apps/web`: `strict` desligado, trate `null` na mão; testes no padrão do vizinho; `pnpm --filter web typecheck` e `pnpm --filter web test` da raiz do checkout.
- Motor: `cd apps/api-ai-squad && uv run pytest tests/unit -q` (unitários; integração exige Docker: `uv run pytest tests/integration -q`); `uv run ruff check app tests scripts`; `uv run mypy app` se o Makefile o roda (`make typecheck`).
- Nada de commit nem push: o trabalho fica na árvore; as mensagens são propostas no fim. Nenhum travessão em texto.
- Contrato entre front e motor fixado aqui: `deliverable_layout = {"nome": str|null, "cabecalho": str, "abas": [{"value", "label", "modulos": (str | str[])[]}]}`; `GET /squad/v1/componentes` devolve `[{"slug": str, "path": str, "contrato": object}]` ordenado por slug; o item da lista `GET /squad/v1/methods` ganha `generates: string[]`.

## Review Focus

1. Squad lido do banco com `deliverable_layout` cujo template não está nos 4 compostos do front: a Estrutura abre, lista as abas pelo rótulo do registro e o Salvar não grava `null`. Teste em T4.
2. Squad novo, sem template e sem estrutura: a aba mostra o aviso e a biblioteca; “Usar neste squad” copia sem perguntar; o PUT recebe `{nome, cabecalho, abas}`. Teste em T4.
3. PUT com um slug que não é componente publicado: 422 nomeando o caminho; o front mostra o toast com o motivo. Teste em T8 e T5.
4. Dois módulos iguais em abas diferentes, `value` repetido ou grupo vazio: 422 antes de tocar o banco. Teste em T8.
5. Migração do acervo é idempotente: rodar duas vezes não cria versão nem muda hash; squad com `deliverable_layout` já gravado não é tocado. Teste em T11.

---

## Frente A: front (`apps/web`)

### Task 1: a estrutura mora no squad (`deliverable-tabs.ts`, `templates.ts`, `studio-types.ts`)

**Files:**
- Modify: `studio/lib/studio-types.ts` (StudioSquad, ao lado de `deliverableTemplate`)
- Modify: `studio/lib/deliverable-tabs.ts`
- Modify: `studio/lib/templates.ts` (`usarTemplate`, novo `renomearEstrutura`)
- Test: `studio/lib/deliverable-tabs.test.ts`, novo `studio/lib/templates.test.ts`

**Interfaces:**
- Produces:
  - `StudioSquad.deliverableCabecalho?: string | null` (o módulo do cabeçalho da estrutura; ausente = herdado do template) e `StudioSquad.deliverableNome?: string | null`.
  - `interface AbasDoEntregavel { nome: string | null; cabecalho: string | null; abas: StudioDeliverableTab[]; herdadoDaForma: boolean }`.
  - `abasDoEntregavel(squad, template, corpus)`: `cabecalho = squad.deliverableCabecalho ?? layout?.cabecalho ?? null`; `nome = squad.deliverableNome ?? null`; o resto como hoje.
  - `gravarAbas(squad, cabecalho, abas)` passa a gravar também `deliverableCabecalho: cabecalho`.
  - `interface LayoutDoEntregavelV3 { nome?: string | null; cabecalho: string; abas: StudioDeliverableTab[] }`.
  - `layoutParaOBanco(squad, template, corpus)`: devolve `null` só quando o squad não declarou nada (sem `deliverableCabecalho`, sem abas e sem módulos); com declaração, `cabecalho = squad.deliverableCabecalho ?? layout?.cabecalho`, e sem nenhum cabeçalho devolve `null`; devolve `{ nome: squad.deliverableNome ?? null, cabecalho, abas }`.
  - `escolhaDoLayout(layout)`: devolve `{ deliverableTabs, deliverableModules: modulosDasAbas(layout.cabecalho, layout.abas), deliverableCabecalho: layout.cabecalho, deliverableNome: layout.nome ?? null }`; com `abas: []` e cabeçalho, devolve cabeçalho e nome com `deliverableTabs: []`.
  - `usarTemplate(squad, path, corpus): StudioSquad` em `templates.ts` passa a COPIAR: `deliverableTemplate: path`, `deliverableCabecalho: corpus.layouts[path]?.cabecalho ?? null`, `deliverableTabs` (as abas do layout, `valor/rotulo` → `value/label`, grupos copiados), `deliverableModules: modulosDasAbas(cabecalho, abas)`, `deliverableNome: nomeDoTemplate(path)`. Template fechado (sem layout): `deliverableTabs: []`, `deliverableCabecalho: null`, `deliverableModules: []`, `deliverableNome: nomeDoTemplate(path)`.
  - `renomearEstrutura(squad, nome): StudioSquad` em `templates.ts`: `deliverableNome: nome.trim() || null`.

- [ ] **Step 1: testes que falham** em `deliverable-tabs.test.ts`:
  - `layoutParaOBanco` com `deliverableCabecalho: "cabecalho-da-crise"`, `deliverableTabs` de uma aba e `template: null` devolve `{ nome: null, cabecalho: "cabecalho-da-crise", abas: [...] }` (hoje devolve `null`).
  - `escolhaDoLayout({ nome: "Impactos", cabecalho: "cabecalho-da-crise", abas: [...] })` devolve `deliverableCabecalho`, `deliverableNome: "Impactos"` e `deliverableModules[0] === "cabecalho-da-crise"`.
  - `gravarAbas(squad, "cabecalho-da-crise", abas).deliverableCabecalho === "cabecalho-da-crise"`.
  - Novo `templates.test.ts`: `usarTemplate(crise sem escolha, CRISE, corpus)` copia 3 abas com `value` `recomendacao/mapa/contexto`, `deliverableCabecalho: "cabecalho-da-crise"`, `deliverableNome: "Mapa de impactos"`, `deliverableModules` igual (como conjunto) a `corpus.layouts[CRISE].modulos`; `usarTemplate` com template fechado (`readout-decision-council.html`) zera abas e cabeçalho; `renomearEstrutura(s, "  ")` volta a `null`.
- [ ] **Step 2: rodar** `pnpm --filter web test -- deliverable-tabs templates` e ver falhar.
- [ ] **Step 3: implementar** as assinaturas acima. Atualize os comentários de cabeçalho dos dois arquivos: o cabeçalho e o nome agora são do squad; “herdado da forma” só vale sem declaração.
- [ ] **Step 4: rodar** os dois testes e ver passar; `pnpm --filter web typecheck` (vai acusar os consumidores de `AbasDoEntregavel` que as próximas tarefas ajustam; anote, não corrija aqui o que é de T2 e T3).

### Task 2: o nome é do squad; a loja perde `nomesDasEstruturas`

**Files:**
- Delete: `studio/lib/use-nomes-das-estruturas.ts`
- Modify: `studio/lib/studio-store.tsx` (tirar `nomesDasEstruturas`, `estrutura/rename` e o `case`), `studio/lib/studio-store.test.tsx` se citar
- Modify: `studio/deliverable/DeliverableView.tsx`, `studio/deliverable/TemplateDetail.tsx`, `studio/deliverable/DeliverableSummary.tsx`, `studio/deliverable/DeliverableLibrary.tsx` (o `nomeDe` continua como prop; só muda quem o calcula)
- Test: `studio/deliverable/NomeDaEstrutura.test.tsx` (reescrever), `studio/deliverable/DeliverableView.test.tsx`

**Interfaces:**
- Consumes: `renomearEstrutura`, `abasDoEntregavel().nome` (T1).
- Produces: em `DeliverableView`, `nomeDe(path) = path === template ? (nome ?? nomeDoTemplate(path)) : nomeDoTemplate(path)`; `onRenomear` chega ao `TemplateDetail` só quando `emUso` (o lápis some dos outros templates e some sem squad). `DeliverableSummary` usa `nome ?? nomeDoTemplate(template)` do `useEdicaoDaEstrutura` (que passa a devolver `nome`).

- [ ] **Step 1: reescrever `NomeDaEstrutura.test.tsx`** com um `Harness` como o do `DeliverableView.test.tsx` (estado local, `ultimo`): o lápis grava `ultimo.deliverableNome === "Impactos da crise"` e o título, a trilha e a coluna mostram o nome; `Esc` desiste; um template que não está em uso **não** tem “Renomear a estrutura”; sem squad aberto não há lápis. Apagar o `describe` do reducer.
- [ ] **Step 2: rodar** e ver falhar.
- [ ] **Step 3: implementar.** `useEdicaoDaEstrutura` devolve `nome`. Apagar o hook e o estado da loja; `grep -rn "nomesDasEstruturas\|useNomesDasEstruturas\|estrutura/rename" apps/web/src` tem de ficar vazio.
- [ ] **Step 4: rodar** `pnpm --filter web test -- NomeDaEstrutura DeliverableView DeliverableSummary studio-store` e ver passar.

### Task 3: “Usar neste squad” copia; a aba e o bloco 4 gravam

**Files:**
- Modify: `studio/deliverable/DeliverableView.tsx` (diálogo, `trocar`, novo prop `onSalvar`, `salvando`), `studio/deliverable/TemplateDetail.tsx` (slot `acoes?: ReactNode` no header, ao lado de onde o `Usar neste squad` fica nos outros), `studio/deliverable/DeliverableLibrary.tsx` (`abertoInfo` cai no em uso mesmo fora de `TEMPLATES`)
- Modify: `studio/compose/ComposeView.tsx` (`salvarEntregavel`: `toast.success` + `draft.save()` no sucesso; passar `onSalvar` à `DeliverableView`), `studio/lib/salvar-fases-v3.ts` (`MENSAGENS_DO_ENTREGAVEL`)
- Modify: `studio/lib/squad-ficha-v3.ts` (`squadDaFicha` grava `deliverableTemplate: ficha.readout_template`)
- Modify: `studio/lib/copia-do-cliente.ts` (`assinaturaDoSquad` inclui `deliverableTemplate`, `deliverableCabecalho`, `deliverableNome`, `deliverableTabs`)
- Test: `studio/deliverable/DeliverableView.test.tsx`, `studio/lib/squad-ficha-v3.test.ts` (se existir; senão criar o caso no teste que cobre `squadDaFicha`), `studio/lib/copia-do-cliente.test.ts`

**Interfaces:**
- Consumes: `usarTemplate(squad, path, corpus)` (T1).
- Produces: `DeliverableView` props `onSalvar?: () => Promise<boolean>`; `TemplateDetail` prop `acoes?: ReactNode`.
- Copy (passar pela `aira-ux-writing`): botão **Salvar estrutura** (primário, `size="sm"`, no header do template em uso; desabilitado enquanto salva); diálogo quando o squad já tem estrutura: título “Substituir a estrutura pela de {nome do template}?”, descrição “As abas e os componentes atuais dão lugar aos do template. As sessões já geradas não mudam.”, ação “Substituir estrutura”, cancelar “Cancelar”; toasts “Estrutura salva” e “Estrutura não salva” (erro, com `description` do motivo); `MENSAGENS_DO_ENTREGAVEL = { oQue: 'a estrutura', invalido: 'A estrutura do entregável é inválida' }`.

- [ ] **Step 1: testes que falham** em `DeliverableView.test.tsx`:
  - “Usar neste squad” num squad sem escolha copia: `ultimo.deliverableTabs` tem as abas do template escolhido, `ultimo.deliverableCabecalho` é o cabeçalho dele, `ultimo.deliverableNome` é o nome genérico, `ultimo.deliverableTemplate === path`, sem diálogo.
  - Com estrutura declarada, “Usar neste squad” abre o diálogo “Substituir a estrutura pela de …?” e “Substituir estrutura” copia.
  - Com `onSalvar`, o botão “Salvar estrutura” aparece no template em uso e o chama; sem `onSalvar` não aparece.
  - Squad cujo `deliverableTemplate` não está em `TEMPLATES` (por exemplo `library/visual-artifacts/readout-x.html`) com `deliverableCabecalho: "cabecalho-da-crise"` e abas: a Estrutura abre (há `complementary` “Estrutura do entregável”).
  - `copia-do-cliente.test.ts`: mudar `deliverableNome` muda a assinatura.
  - `squadDaFicha` com `readout_template` devolve `squad.deliverableTemplate` igual.
- [ ] **Step 2: rodar** e ver falhar.
- [ ] **Step 3: implementar.** Em `ComposeView.salvarEntregavel`, depois do `ok`: `toast.success("Estrutura salva")` e `draft.save()` (a validação pode bloquear o `savedAt`; o toast sai mesmo assim). O `Continuar` do bloco 4 chama o mesmo caminho.
- [ ] **Step 4: rodar** `pnpm --filter web test -- DeliverableView copia-do-cliente squad-ficha ComposeView PlanContent` e ver passar.

### Task 4: catálogo de componentes e `gera` do banco no Studio

**Files:**
- Create: `studio/lib/use-componentes-do-banco.ts` (molde: `use-templates-do-banco.ts`; `COMPONENTES_DO_BANCO = "/squad/v1/componentes"`; devolve `ReadonlySet<string> | null` dos `slug`)
- Modify: `studio/lib/methods-api.ts` (`MetodoDaEstante.generates?: string[]`), `studio/lib/use-studio-methods.ts` (`metodosDaEstante`: `generates: m.generates ?? gera[m.slug]`, só quando houver)
- Modify: `studio/lib/modulos.ts` (`modulosDisponiveis(squad, template, agents, corpus, opcoes?: { gera?: Record<string, string[]>; noBanco?: ReadonlySet<string> | null })`: `gera` vence `corpus.gera` por método; com `noBanco` não nulo, módulo fora dele não entra)
- Modify: `studio/deliverable/use-edicao-da-estrutura.ts` (aceita `componentesDoBanco` e `gera` e repassa), `studio/deliverable/DeliverableView.tsx`, `studio/deliverable/DeliverableSummary.tsx` (props opcionais `componentesDoBanco`, `gera`), `studio/plan/PlanContent.tsx` (repassa ao `DeliverableSummary`), `studio/compose/ComposeView.tsx` (chama `useComponentesDoBanco()` e monta `gera` dos métodos da estante: `Object.fromEntries(methods.filter(m => m.generates).map(m => [m.slug, m.generates]))`; confira de onde o `ComposeView` já lê os métodos: `useStudioMethods`/`EstanteDeMetodos` ou `state.methods`)
- Test: `studio/lib/modulos.test.ts`, `studio/lib/use-studio-methods.test.ts` (se existir o teste de `metodosDaEstante`), `studio/deliverable/DeliverableView.test.tsx`

**Interfaces:**
- Consumes: `GET /squad/v1/componentes` e `generates` na lista de métodos (Frente B, T9 e T10). Até a rota existir, o hook devolve `null` e nada é filtrado.

- [ ] **Step 1: testes que falham**: `modulosDisponiveis` com `opcoes.gera = { "swot": ["mapa-de-impactos"] }` e um agente com `swot` traz `mapa-de-impactos` em “Trazidos por”; com `noBanco = new Set(["cabecalho-da-crise"])` só ele fica; `metodosDaEstante([{ ..., generates: ["x"] }])` devolve `generates: ["x"]` e sem a chave cai no `gera` da fixture. `DeliverableView` com `componentesDoBanco` que não tem `leitura-transversal`: o popover “Adicionar componente” não o lista.
- [ ] **Step 2: rodar** e ver falhar.
- [ ] **Step 3: implementar.**
- [ ] **Step 4: rodar** os testes e `pnpm --filter web typecheck`.

### Task 5: vocabulário na tela

**Files:**
- Modify: `studio/deliverable/DeliverableView.tsx` (`Secao` ids `estrutura` | `componentes`; rótulos iguais), `studio/deliverable/DeliverableStructure.tsx` (“Headline ·” → “Cabeçalho ·”), `components/SquadSessionCanvas.tsx` (“Readout final” → “Entregável final”), `studio/plan/PlanContent.tsx` (nada: “Escolher template” fica, é o ponto de partida)
- Test: os que citarem “Headline” ou “Readout final” (`grep -rn "Headline\|Readout final" apps/web/src`)

- [ ] **Step 1:** `grep -rn 'Headline\|Readout final\|"templates"' apps/web/src/features/aira-squad` e ajustar testes.
- [ ] **Step 2:** aplicar; rodar `pnpm --filter web test -- DeliverableStructure SquadSessionCanvas DeliverableView` e ver passar.

### Task 6: verificação da frente A

- [ ] `pnpm --filter web typecheck` → 0 erros novos (a develop tinha 0 em 29/10).
- [ ] `pnpm --filter web test` → só os 9 vermelhos antigos em 6 arquivos (nota 39 §7); liste-os na entrega.
- [ ] Guarda de tokens: `node scripts/dev/aira-guardrails.mjs check` se existir neste checkout; senão `grep -rn -E 'bg-(violet|amber|red|green|blue)-[0-9]|#[0-9a-f]{6}' <arquivos tocados>` vazio.

---

## Frente B: motor (`apps/api-ai-squad`)

### Task 7: o caminho do contrato num lugar só

**Files:**
- Create: `app/shared/domain/deliverable.py` com `COMPONENT_CATEGORY = "modulo"` e `def component_contract_path(slug: str) -> str` (`library/visual-artifacts/modulos/{slug}/contrato.json`)
- Modify: `app/modules/orchestration/domain/deliverable/componentes.py` (`caminho_do_contrato` e `CATEGORIA_MODULO` passam a reexportar o shared; o `__all__` fica)
- Test: `tests/unit/orchestration/domain/deliverable/test_componentes.py` continua verde

- [ ] **Step 1:** criar o módulo, trocar as duas definições por import, rodar `uv run pytest tests/unit/orchestration/domain/deliverable -q`.

### Task 8: validação do `deliverable_layout` no PUT (formato e existência) e `nome`

**Files:**
- Modify: `app/modules/admin/interfaces/http/schemas.py` (`DeliverableLayoutIn.nome: str | None = Field(default=None, max_length=200)`; um `field_validator` que vira `None` o nome só de espaços)
- Modify: `app/modules/admin/domain/rules.py` (novo `deliverable_layout_problems(layout: JsonObject | None) -> list[str]`, chamado em `_squad_problems`)
- Modify: `app/modules/admin/infrastructure/persistence/references.py` (ramo `SquadBody`: para cada slug de `cabecalho` e dos `modulos` das abas, `await self._artifact(component_contract_path(slug), COMPONENT_CATEGORY, missing)`; os ids entram em `visual_artifacts`)
- Modify: `tests/fakes/admin_library.py` (o resolvedor fake faz o mesmo com `artifact(path, "modulo")`)
- Modify: `app/modules/admin/interfaces/http/compat/schemas.py` (`PanelSquadIn.deliverable_layout: DeliverableLayoutIn | None = None`; em `merged_into`, só quando `"deliverable_layout" in self.model_fields_set`: `deliverable_layout=self.deliverable_layout.model_dump() if self.deliverable_layout else None`; ausente mantém o atual)
- Test: `tests/unit/admin/domain/test_rules.py` (criar se não houver, no padrão dos vizinhos), `tests/unit/admin/interfaces/test_compat_routes.py`

**Interfaces:**
- Produces: `deliverable_layout_problems` acusa, com estas mensagens: `deliverable_layout: tab value 'x' repeated`; `deliverable_layout: module 'y' appears more than once`; `deliverable_layout: tab 'x' has an empty group`; `deliverable_layout: invalid module slug 'z'` (regra `SLUG_PATTERN` de `rules.py`); `deliverable_layout: cabecalho must not be blank`. Layout `None` não acusa nada.
- Consumes: `component_contract_path`, `COMPONENT_CATEGORY` (T7).

- [ ] **Step 1: testes que falham.**
  - `test_rules.py`: cada mensagem acima com um layout mínimo; layout válido devolve `[]`.
  - `test_compat_routes.py`: o `LAYOUT` existente passa a precisar de `env.store.seed_visual_artifact("library/visual-artifacts/modulos/<slug>/contrato.json", "modulo")` para `cabecalho-da-crise`, `veredito`, `a`, `b`; novo `test_v1_squad_refuses_a_layout_whose_component_is_not_published` (422, `detail` cita `visual artifact 'library/visual-artifacts/modulos/x/contrato.json' of category 'modulo'`); novo `test_v1_squad_keeps_the_structure_name` (`nome: "Impactos da crise"` volta na ficha; `nome: "  "` volta `None`); novo `test_studio_put_keeps_the_layout_when_the_body_omits_it` e `..._replaces_it_when_the_body_carries_it` em `/squad/studio/squads/{slug}` (`PanelSquadIn`).
- [ ] **Step 2: rodar** `uv run pytest tests/unit/admin -q` e ver falhar.
- [ ] **Step 3: implementar.**
- [ ] **Step 4: rodar** e ver passar; `uv run pytest tests/unit -q` inteiro.

### Task 9: `GET /squad/v1/componentes`

**Files:**
- Modify: `app/modules/admin/application/ports/library.py` (`LibraryReader.list_componentes() -> tuple[Componente, ...]`; `@dataclass(frozen=True, slots=True) class Componente: slug: str; path: str; contrato: JsonObject` ao lado de `ResolvedReferences` ou em `domain/sheet.py`, siga o padrão de `Summary`)
- Modify: `app/modules/admin/infrastructure/persistence/reader.py` (`list_componentes`: `visual_artifact` `category='modulo'` com `published_version_id`, join em `visual_artifact_version.context_schema`, ordenado por `path`; o slug é o penúltimo segmento do `path`; contrato = `json.loads(context_schema)` quando objeto, senão `{}`)
- Modify: `tests/fakes/admin_library.py` (o leitor fake lista os artefatos `modulo` do estado; `seed_visual_artifact(path, category, context_schema: str | None = None)` guarda o contrato)
- Modify: `app/modules/admin/application/use_cases/entities.py` (`ListComponentesUseCase`, molde `ListReadoutsUseCase`), `app/modules/admin/application/ports/inbound/entities.py` (`ListComponentes` Protocol), `app/modules/admin/interfaces/http/dependencies.py`, `app/bootstrap/container.py` (campo e wiring), `app/modules/admin/interfaces/http/compat/v3_router.py` (`_componentes_router()`: `GET /squad/v1/componentes` → `[{"slug", "path", "contrato"}]`, `summary="v3: componentes do entregável"`, só `mjv-admin` como `templates`)
- Test: `tests/unit/admin/interfaces/test_compat_routes.py`, `tests/integration/admin/test_reader.py` ou o arquivo onde `list_readouts` é testado contra o Postgres (adicione o caso irmão)

- [ ] **Step 1: teste que falha**: `test_v1_componentes_lists_the_published_components_with_their_contract`: semeia dois `modulo` (um com `context_schema='{"x": 1}'`) e um `readout`; a resposta é só os dois, ordenados por slug, com `contrato`.
- [ ] **Step 2: rodar** e ver falhar. **Step 3: implementar.** **Step 4: rodar** e ver passar.

### Task 10: `generates` na lista de métodos

**Files:**
- Modify: `app/modules/admin/domain/sheet.py` (`Summary.generates: tuple[str, ...] = ()` ou o campo equivalente que a lista de métodos carrega; confira como `sources`/`modes` chegam ao item da lista em `reader._summary_columns`/`_summary` e no `v3_router`)
- Modify: `app/modules/admin/infrastructure/persistence/reader.py`, `tests/fakes/admin_library.py`, `app/modules/admin/interfaces/http/compat/v3_router.py` (o item da lista de métodos leva `"generates": [...]`)
- Test: `tests/unit/admin/interfaces/test_compat_routes.py` (o teste da lista de métodos passa a conferir `generates`)

- [ ] **Step 1: teste que falha** (método criado com `generates: ["matriz-swot"]` aparece na lista com a chave). **Steps 2 a 4:** rodar, implementar, rodar.

### Task 11: seed por ambiente, contrato atualizado, contrato vazio sem aviso, migração do acervo

**Files:**
- Modify: `scripts/seed_readouts.py` (flag `--force-env` que dispensa o `ENV=local`; artefato já existente cujo `content_hash` da versão publicada difere ganha versão nova `version+1`, `published`, e o `published_version_id` anda; o retorno vira `(created, updated, total)`)
- Modify: `app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py` (`_contratos`: o aviso `deliverable_component_without_contract` só para slug sem linha no banco; `{}` entra como `{}` e `montar_contratos` o ignora sem log)
- Create: `apps/api-ai-squad-old/crew_data/library/visual-artifacts/readout-{crisis-committee,ideation-workshop,opportunity-committee,concept-ideation-sprint}.layout.json`, copiados em bytes de `D:\Git\_worktrees\aira-plataform\crew-data-rebase\apps\api-ai-squad\crew_data\library\visual-artifacts\` (CRLF preservado) e acrescidos da chave `"nome"` com o nome genérico de `apps/web/src/features/aira-squad/studio/lib/templates.ts` (“Mapa de impactos”, “Mural de ideias”, “Mapa de oportunidades”, “Conceitos 360”)
- Create: `scripts/migrate_deliverable_layouts.py` (`python -m scripts.migrate_deliverable_layouts [--dry-run] [--force-env]`): lê os `readout-*.layout.json`; para toda versão corrente (rascunho ou publicada) de squad ativo do acervo compartilhado com `readout_template` que tenha layout e `deliverable_layout IS NULL`, grava `{nome, cabecalho, abas: [{value: valor, label: rotulo, modulos}]}` com `UPDATE ai_crew.squad_version`; imprime slug a slug; idempotente. Função pura `layout_para_o_banco(layout_json: dict) -> dict` exportada e testada.
- Test: `tests/unit/scripts/test_migrate_deliverable_layouts.py` (a pura: chaves, ordem das abas, grupos preservados, `nome`), `tests/unit/scripts/test_seed_readouts.py` se existir (a decisão “hash igual pula, diferente atualiza” como função pura `_acao(existente_hash, novo_hash)`), `tests/integration/catalog/test_deliverable_contract.py` (contrato `{}` não loga aviso: use `caplog`)

- [ ] **Step 1: testes que falham.** **Step 2: rodar.** **Step 3: implementar.** **Step 4: rodar**: `uv run pytest tests/unit -q`; com Docker, `uv run pytest tests/integration/catalog -q`.
- [ ] **Step 5:** `make migrate` já está em `v4_0017`; rodar `uv run python -m scripts.seed_readouts` e `uv run python -m scripts.migrate_deliverable_layouts --dry-run` contra o banco local se ele estiver de pé (`docker compose ps`); colar a saída na entrega. Sem banco, dizer que não rodou.

### Task 12: docs do motor

**Files:**
- Modify: `apps/api-ai-squad/docs/decisions.md` (AD-37: a estrutura do entregável, o `nome`, as guardas do PUT, o catálogo, o `generates` na lista, a migração do acervo; 29/10/2026; cita a spec e a auditoria)
- Create: `docs/handoff-backend/40-estrutura-do-entregavel.md` (o que mudou, rotas, formato, como rodar seed e migração, o que ficou fora: identidade do módulo, fase → componente, colisões, `_regras`, chat e RAG, `.md`/PDF por forma, `meta.forma` sempre)

- [ ] **Step 1:** escrever as duas notas sem travessão, com arquivo e linha.

### Task 13: verificação da frente B

- [ ] `uv run ruff check app tests scripts` e `make typecheck` (ou `uv run mypy app`) limpos.
- [ ] `uv run pytest tests/unit -q` → só os 4 vermelhos antigos (nota 39 §7); listar.
- [ ] Com Docker: `uv run pytest tests/integration -q` → só os 7 antigos (Redis e worker); listar.
