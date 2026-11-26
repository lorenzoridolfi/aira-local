# Entregável do squad de ponta a ponta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O que se edita no bloco 4 do Workflows (abas, componentes e suas dependências) passa a ser uma chave do squad que o motor lê ao montar a síntese, que a gravação do Studio envia ao backend, e que a sala usa para desenhar o entregável da sessão, sem depender de um layout escrito à mão no front por template.

**Architecture:** `entregavel.abas` entra no `squad.yaml` ao lado de `modulos` (parser, entidade, serializer, grafo), vira `Squad.deliverable_tabs` no motor, e `_exemplo_montado` passa a montar o contrato da síntese pelas abas quando declaradas; a forma usada viaja em `deliverable.data.meta.forma`, copiada no momento da sessão. A sala monta o `ReadoutComposto` por `meta.forma` quando ela vem, e só cai em `LAYOUTS[kind]` nas sessões antigas. O `PUT /squad/studio/squads/{slug}` ganha o bloco `entregavel` e o `ai_crew` ganha duas colunas por versão. No editor, adicionar um componente traz o que ele `requer`, tirar um que outro requer pergunta e tira juntos, mover é arrastar e soltar, e cada componente disponível diz qual fase o alimenta.

**Tech Stack:** Python 3.13 (FastAPI, pydantic v2, SQLAlchemy, alembic, pytest), React 19 + `@aira/ui` + Vitest/Testing Library, corpus em YAML/JSON em `apps/api-ai-squad/crew_data`.

**Spec:** `docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md` (§1 decisão, §3.1 a forma da declaração, §3.2 o motor, §3.3 a sala, §3.4 o estúdio). A spec mira o motor v4 da develop; este plano a implementa no motor desta branch (`apps/api-ai-squad/src`), que é onde os contratos por módulo e o `layout.json` existem, como referência para o porte. O que foge da spec está dito na tarefa.

## Global Constraints

- Motor e corpus: antes de escrever, ler `.tasks/obsidian-vault/20-chaves/chaves-do-squad.md` (linhas 68-69 e 81) e `chaves-do-modulo.md`; depois de escrever por Bash/python, rodar à mão `gerar-acervo.py`, `gerar-canvas-chains.py` e `validar-vault.py` (o hook só dispara em Write/Edit). Chave nova exige a linha em `20-chaves/`, no glossário e no `alvo-x-hoje.md`, na mesma entrega.
- No YAML as chaves são em português e na forma do `layout.json`: `abas: [{valor, rotulo, modulos}]`, item que é lista é grupo. Nunca receita, papel ou readout em texto novo.
- Front: só `@aira/ui` e tokens, nunca cor literal; toda string nova passa pelo `aira-ux-writing` (`knowledge/plano.md` para o bloco 4, `library.md` para a aba Entregável) e a regra nova se registra lá. Peças: a Estrutura segue com as próprias linhas (`LinhaDaAba`, `LinhaDoModulo`), não o `ArtifactTree` (regra de 17/09).
- Não tocar em `apps/web/src/features/aira-squad/lib/readout.ts`, `lib/readout-markdown.ts` nem `readout-modules/consulta.tsx`: outra sessão os tem sujos. O download em `.md` pela forma do squad fica fora (spec §3.3.3).
- Nada se commita sem o "pode commitar" explícito: cada tarefa termina com a mensagem proposta e os arquivos nomeados, para o commit ser por pathspec.
- Verificação: `pnpm --filter web typecheck` e os vitest de `features/aira-squad` tocados; `.venv/Scripts/python.exe -m pytest -m "not pg" -q` em `apps/api-ai-squad` (baseline: 51 a 52 falhas antigas, nenhuma nova); os `pg` com o `aira-postgres` de pé.

## Review Focus

- Abas declaradas num squad sem template composto (template `None` ou fechado, sem `layout.json`): o grafo recusa com mensagem que diz o que falta, em vez de o motor montar vazio (Task 1).
- Componente das abas que o front não conhece (módulo novo no corpus sem bloco em `MODULOS`): a sala desenha o resto do documento e deixa esse de fora, nunca lança a exceção de `resolver` (Task 4).
- Sessão antiga, sem `meta.forma`: o caminho por `deliverableKind` continua idêntico, inclusive o iframe do HTML (Task 4).
- `PUT` com `entregavel` e um segundo `PUT` igual: `inalterado`, uma versão só; `PUT` mudando só uma aba: nova gravação (Task 3).
- Tirar um componente que outro escolhido `requer` (a matriz sob o veredito): a tela pergunta, nomeia os dependentes e tira todos; o grafo e a revisão recusam o estado intermediário (Tasks 1 e 5).

---

### Task 1: `entregavel.abas` no corpus, com as guardas

**Files:**
- Modify: `apps/api-ai-squad/src/corpus/entities.py` (`SquadDoc` ~l.728, `VisualArtifactDoc` ~l.143)
- Modify: `apps/api-ai-squad/src/corpus/squad_parser.py` (`_CHAVES_DO_ENTREGAVEL` l.294, bloco `entregavel` l.338-370)
- Modify: `apps/api-ai-squad/src/corpus/parser.py` (`parse_visual_artifacts`, onde lê `layout_modulos`)
- Modify: `apps/api-ai-squad/src/corpus/serializer.py` (`serialize_squad` l.418)
- Modify: `apps/api-ai-squad/src/corpus/graph.py` (`_violacoes_da_heranca_de_modulos` l.532-662, `validate` l.216-234)
- Modify: `.tasks/obsidian-vault/20-chaves/chaves-do-squad.md` (l.69 e l.81), `00-arquitetura/alvo-x-hoje.md` (l.32), `10-entidades/entregavel.md`
- Test: `apps/api-ai-squad/tests/test_corpus_entregavel_abas.py` (novo)

**Interfaces:**
- Produces: `DeliverableTabDoc(_CorpusModel)` com `valor: str`, `rotulo: str`, `modulos: list[str | list[str]]`; `SquadDoc.deliverable_tabs: list[DeliverableTabDoc]` (default `[]`); `VisualArtifactDoc.layout_cabecalho: Optional[str]`; função pura `slugs_das_abas(abas) -> list[str]` em `corpus/entities.py` (planos, na ordem, sem repetição).
- Regras do grafo (erro, não aviso): (a) todo slug das abas existe em `modulos/`; (b) um slug não aparece em duas abas; (c) com `modulos` declarado, `set(slugs_das_abas) ⊆ set(modulos)` e `set(modulos) − slugs_das_abas ⊆ {layout_cabecalho do template}`; (d) abas declaradas exigem template com `layout.json`; (e) para a lista que o squad mostra (declarada ou do layout), cada `requer` de cada módulo também está na lista.

- [ ] **Step 1: Medir antes de endurecer.** Rodar um script na venv que carrega o corpus (`load_corpus`) e lista, para os 14 squads, os módulos mostrados cujo `requer` não está na lista. Se algum squad real falhar, a regra (e) entra como erro só para a escolha DECLARADA e como aviso no log para a herdada; registrar o resultado no corpo do commit.

- [ ] **Step 2: Escrever os testes que falham**, em `tests/test_corpus_entregavel_abas.py`, no padrão de `test_corpus_heranca_de_modulos.py` (`base` com `load_corpus`, `_grafo(base, squads=_troca_squad(...))`, `model_copy`):

```python
def test_parse_le_abas_e_deriva_modulos_quando_ausente(tmp_path): ...
    # squad.yaml com entregavel.template + abas (duas abas, um grupo) e SEM modulos
    # → SquadDoc.deliverable_tabs == [...]; deliverable_modules == slugs_das_abas(abas)
def test_parse_recusa_aba_sem_valor_ou_rotulo(tmp_path): ...  # CorpusError com field "entregavel.abas[0]"
def test_serializer_vai_e_volta_com_abas(tmp_path): ...  # parse(serialize(parse(x))) == parse(x), chave `abas` escrita com valor/rotulo/modulos
def test_grafo_recusa_slug_inexistente_nas_abas(base): ...
def test_grafo_recusa_slug_em_duas_abas(base): ...
def test_grafo_recusa_abas_que_divergem_de_modulos(base): ...  # modulos com um slug fora das abas que não é o cabecalho
def test_grafo_aceita_cabecalho_fora_das_abas(base): ...
def test_grafo_recusa_abas_sem_template_composto(base): ...  # deliverable_template=None
def test_grafo_recusa_requer_fora_da_escolha(base): ...  # tira a matriz e deixa o veredito no diagnostico-e-proposta
def test_os_squads_reais_passam(base): base.validate()
```

- [ ] **Step 3: Rodar e ver falhar.** `cd apps/api-ai-squad && .venv/Scripts/python.exe -m pytest tests/test_corpus_entregavel_abas.py -q` → falhas por atributo/chave desconhecida.

- [ ] **Step 4: Implementar.** `entities.py`: `DeliverableTabDoc`, o campo em `SquadDoc`, `layout_cabecalho` em `VisualArtifactDoc`, `slugs_das_abas`. `parser.py`: ler `cabecalho` do `layout.json` onde já lê `modulos`. `squad_parser.py`: `abas` em `_CHAVES_DO_ENTREGAVEL`; `_abas_do_entregavel(valor, *, origin) -> list[dict]` conferindo lista de mapas com exatamente `valor`/`rotulo`/`modulos` (str ou list[str]); `deliverable_modules` = `_lista(entregavel.get("modulos")) or slugs_das_abas(abas)`. `serializer.py`: `abas=[t.model_dump() for t in squad.deliverable_tabs]` dentro de `entregavel=_so_preenchidos(...)`. `graph.py`: novo método `_violacoes_das_abas_do_entregavel(self, v)` com (a)-(d), chamado em `validate()` logo após a herança; a regra (e) dentro do laço da guarda 2, sobre `lista`.

- [ ] **Step 5: Rodar os testes novos, os de herança, serializer, parser e o montado.** `pytest tests/test_corpus_entregavel_abas.py tests/test_corpus_heranca_de_modulos.py tests/test_corpus_serializer.py tests/test_corpus_graph.py tests/v2/test_v2_exemplo_montado.py -q` → verde.

- [ ] **Step 6: Vault.** Atualizar as três notas (a linha de `entregavel.abas` passa de 🎯 a ✅ com a regra; `alvo-x-hoje` l.32 diz que o motor lê; `entregavel.md` ganha o parágrafo "a forma viaja no dado"), depois `PYTHONPATH=src .venv/Scripts/python.exe ../../.tasks/obsidian-vault/_scripts/gerar-acervo.py`, `gerar-canvas-chains.py` e `python ../../.tasks/obsidian-vault/_scripts/validar-vault.py` → sem erro.

- [ ] **Step 7: Mensagem proposta** (sem commitar): `feat(corpus): o squad declara as abas do entregável em entregavel.abas`, corpo com a medição do Step 1 e as cinco regras.

---

### Task 2: O motor monta pelas abas e a forma viaja no dado

**Files:**
- Modify: `apps/api-ai-squad/src/v2/engine/models.py` (`Squad` l.383-398)
- Modify: `apps/api-ai-squad/src/v2/engine/loader.py` (l.508-510)
- Modify: `apps/api-ai-squad/src/v2/engine/deliverable.py` (`_exemplo_montado` l.184, `_load_context_example` l.326, `_build_meta` l.2282, `build_deliverable` l.4244-4245)
- Test: `apps/api-ai-squad/tests/v2/test_v2_exemplo_montado.py`, `apps/api-ai-squad/tests/test_v2_deliverable_build.py`

**Interfaces:**
- Consumes: `SquadDoc.deliverable_tabs` (Task 1).
- Produces: `Squad.deliverable_tabs: list[dict]` (cada um `{valor, rotulo, modulos}`); `_exemplo_montado(rel, escolha=None, abas=None)`; `_forma_do_entregavel(rel, abas) -> dict | None` devolvendo `{"template": rel, "cabecalho": str, "abas": [...], "origem": "squad" | "template"}` (None sem `layout.json`); `_build_meta(squad, challenge, member_names, forma=None)` que grava `meta["forma"]` só quando `forma` não é None.
- Regra de montagem com abas: slugs = `[layout.cabecalho] + slugs_das_abas(abas)`; ordem = a do `layout.modulos` para os que estão nele, depois os demais na ordem das abas. Sem abas, o comportamento de hoje (recorte do layout pela escolha), byte a byte.

- [ ] **Step 1: Testes que falham.** Em `test_v2_exemplo_montado.py`: `test_com_abas_monta_o_cabecalho_e_os_modulos_das_abas` (abas com um subconjunto do layout da crise → chaves do montado são as do cabeçalho + desses módulos, na ordem do layout), `test_com_abas_modulo_fora_do_layout_entra_no_fim` (um módulo de outro template → aparece depois dos do layout), `test_sem_abas_nada_muda` (igual ao monolítico, já existente). Em `test_v2_deliverable_build.py`: `test_meta_leva_a_forma_do_template_quando_o_squad_nao_declara_abas` (`data["meta"]["forma"]["origem"] == "template"` e `abas` iguais ao `layout.json` do decision-council? Esse é fechado: use um template com layout, `readout-crisis-committee.html`), `test_meta_leva_as_abas_do_squad_quando_declaradas` (`origem == "squad"`, `abas` == as declaradas, e o número de chamadas do `_Synth` cai para os fragmentos dos módulos escolhidos).

- [ ] **Step 2: Rodar e ver falhar.** `pytest tests/v2/test_v2_exemplo_montado.py tests/test_v2_deliverable_build.py -q`.

- [ ] **Step 3: Implementar** os quatro pontos de `deliverable.py`, o campo em `models.py` e a cópia em `loader.py` (`deliverable_tabs=[t.model_dump() for t in doc.deliverable_tabs]`).

- [ ] **Step 4: Rodar.** Os dois arquivos acima mais `tests/v2/test_v2_secoes_derivadas.py tests/v2/test_v2_loader_n1.py tests/test_deliverable.py -q` → verde. Depois `pytest -m "not pg" -q` inteira → só as falhas antigas (anotar o número).

- [ ] **Step 5: Vault.** O hook não roda em escrita por python: repetir `gerar-acervo.py`, `gerar-canvas-chains.py`, `validar-vault.py`.

- [ ] **Step 6: Mensagem proposta**: `feat(motor): a síntese monta pelas abas do squad, e a forma viaja em meta.forma`.

---

### Task 3: O Studio grava o entregável no backend

**Files:**
- Modify: `apps/api-ai-squad/src/routes/studio.py` (`SquadDoPainel` l.75-116, `_para_documentos` l.142-187)
- Modify: `apps/api-ai-squad/src/ai_crew/entities.py` (`SquadDoc` l.38-75), `ai_crew/models.py` (`squad_version` l.549+), `ai_crew/writer.py` (`_gravar_versao` do squad, `hash_do_payload` já cobre por `model_dump`), `ai_crew/leitura.py` (SELECT da ficha do squad l.150-180), `ai_crew/escrita.py` (`CAMPOS["squad"]`, se existir)
- Create: `apps/api-ai-squad/alembic/versions/d4e5f6a7b8c9_ai_crew_entregavel_do_squad.py` (`down_revision = "9a8b7c6d5e4f"`, `AI_CREW_DB_SCHEMA` obrigatório como em `c9f2a7d31b04`)
- Modify: `apps/web/src/features/aira-squad/studio/lib/studio-payload.ts` (`SquadPayload` l.80-99, `montarPayload`)
- Test: `apps/api-ai-squad/tests/test_routes_studio.py`, `tests/test_pg_routes_studio.py`, `apps/web/src/features/aira-squad/studio/lib/studio-payload.test.ts`

**Interfaces:**
- Produces (HTTP, corpo do PUT): `entregavel: { template: string | null, modulos: string[], abas: [{ valor: string, rotulo: string, modulos: (string | string[])[] }] }`, opcional (default vazio = herdado). 422 quando um slug aparece em duas abas, quando `abas` não é lista de mapas, ou quando `modulos` tem slug que as abas não têm e não é o único fora (o cabeçalho). O template continua resolvido por `squad_visual_artifact`; `modulos` e `abas` vão para `squad_version.deliverable_modules TEXT[]` e `squad_version.deliverable_tabs JSONB`.
- Produces (front): `SquadPayload.entregavel: EntregavelDoPayload` montado de `templateDoSquad(squad, recipe)`, `squad.deliverableModules ?? []` e `squad.deliverableTabs ?? []` com `value→valor`, `label→rotulo`.

- [ ] **Step 1: Testes que falham.** Herméticos em `test_routes_studio.py`: `test_entregavel_com_slug_em_duas_abas_e_422`, `test_entregavel_com_abas_que_nao_sao_lista_e_422`, `test_entregavel_com_chave_desconhecida_e_422` (`{"abas": [], "cor": "x"}`), e remover `deliverableTabs` do parametrize de rascunho local só se ele passar a ser aceito (não passa: a chave é `entregavel`; o teste fica). `pg` em `test_pg_routes_studio.py`: `test_entregavel_chega_as_duas_colunas` (SELECT `deliverable_modules`, `deliverable_tabs`), `test_entregavel_igual_e_inalterado`, `test_mudar_uma_aba_reescreve_o_rascunho`. Front em `studio-payload.test.ts`: `montarPayload` emite `entregavel` com as chaves em português e `modulos` vazio quando o squad não declarou.

- [ ] **Step 2: Rodar e ver falhar.** `pytest tests/test_routes_studio.py -q`; `npx vitest run src/features/aira-squad/studio/lib/studio-payload.test.ts`.

- [ ] **Step 3: Implementar** o contrato (`AbaDoPainel`, `EntregavelDoPainel` com `field_validator` para a repetição), o mapeamento em `_para_documentos`, as entidades e colunas do `ai_crew`, a migration, a leitura, e o `montarPayload`.

- [ ] **Step 4: Rodar.** Herméticos verdes; aplicar a migration no banco local (`AI_CREW_DB_SCHEMA=<o do .env> .venv/Scripts/python.exe -m alembic upgrade head`, com o `aira-postgres` de pé) e `pytest -m pg tests/test_pg_routes_studio.py -q` verde; vitest do payload verde; `pnpm --filter web typecheck` 0.

- [ ] **Step 5: Mensagem proposta**: `feat(api-ai-squad): o PUT do Studio grava template, componentes e abas do entregável`.

---

### Task 4: A sala desenha pela forma do squad

**Files:**
- Modify: `apps/web/src/features/aira-squad/lib/squad-engine.ts` (`ReadoutMeta` ~l.137-150: `forma?: FormaDoEntregavel`)
- Create: `apps/web/src/features/aira-squad/readout-modules/forma.ts`
- Modify: `apps/web/src/features/aira-squad/components/DeliverableReadout.tsx`, `components/SquadSessionCanvas.tsx` (l.395-399, a regra de `tela`)
- Test: `apps/web/src/features/aira-squad/readout-modules/forma.test.ts` (novo), `components/DeliverableReadout.test.tsx`, `components/SquadSessionCanvas.test.tsx`

**Interfaces:**
- Produces: `FormaDoEntregavel { template?: string | null; cabecalho: string; abas: { valor: string; rotulo: string; modulos: (string | string[])[] }[]; origem?: "squad" | "template" }`; `layoutDaForma(forma: FormaDoEntregavel, base?: Layout): Layout | null` (converte `valor→value`, `rotulo→label`; herda de `base` os `rotulos` e, por `value`, `grupos` e `className`; descarta slug sem entrada em `MODULOS` e aba que ficou vazia; `null` se o cabeçalho não existe em `MODULOS`); `layoutDoEntregavel(data: DeliverableData): Layout | null` (`meta.forma` vence; senão `LAYOUTS[deliverableKind(data)]`; senão `null`).
- `SquadSessionCanvas`: `tela = Boolean(data && layoutDoEntregavel(data))`.

- [ ] **Step 1: Testes que falham.** `forma.test.ts`: converte e herda rótulos do layout base; descarta módulo desconhecido e aba vazia sem lançar; `layoutDoEntregavel` prefere a forma à receita; sem forma e sem receita conhecida devolve `null`. `DeliverableReadout.test.tsx`: `renderiza pela forma do squad mesmo sem receita conhecida` (meta sem `recipe`, com `forma` de duas abas com rótulos próprios → as duas `tab` aparecem com esses nomes). `SquadSessionCanvas.test.tsx`: `com meta.forma o entregável abre em tela, não no iframe`.

- [ ] **Step 2: Rodar e ver falhar.** `npx vitest run src/features/aira-squad/readout-modules/forma.test.ts src/features/aira-squad/components/DeliverableReadout.test.tsx src/features/aira-squad/components/SquadSessionCanvas.test.tsx`.

- [ ] **Step 3: Implementar** `forma.ts`, o tipo em `squad-engine.ts`, o despacho em `DeliverableReadout.tsx` (importa `layoutDoEntregavel` dentro do `lazy`, como hoje importa `layouts`), e a regra de `tela` no canvas.

- [ ] **Step 4: Rodar** os três arquivos, `src/features/aira-squad/readout-modules/` inteiro (a paridade) e o typecheck → verde.

- [ ] **Step 5: Mensagem proposta**: `feat(web): a sala desenha o entregável pela forma que veio na sessão`.

---

### Task 5: O editor respeita dependências e diz quem alimenta

**Files:**
- Modify: `apps/web/src/features/aira-squad/studio/lib/deliverable-tabs.ts`, `studio/lib/studio-validate.ts` (bloco do entregável l.326-400), `studio/deliverable/use-edicao-da-estrutura.ts`, `studio/deliverable/DeliverableStructure.tsx` (`Disponiveis` ~l.590+, o botão `Tirar`)
- Test: `studio/lib/deliverable-tabs.test.ts`, `studio/lib/studio-validate.test.ts` (ou o arquivo de teste existente da validação), `studio/deliverable/DeliverableView.test.tsx`, `studio/plan/PlanContent.test.tsx`

**Interfaces:**
- Produces em `deliverable-tabs.ts`: `fechoDeDependencias(slug, corpus): string[]` (o que `slug` requer, transitivo, em ordem de dependência, sem o próprio); `escolherModulo(abas, value, slug, corpus?)` (com `corpus`, insere antes de `slug` as dependências que ainda não estão em aba nenhuma); `dependentesEscolhidos(abas, slug, corpus): string[]` (os escolhidos que requerem `slug`, transitivo, na ordem das abas); `tirarModulos(abas, slugs)`.
- `EdicaoDaEstrutura` ganha `dependentesDe: (slug) => string[]` e `fasesQueAlimentam: (slug) => string[]` (nomes das fases, de `blocosNomeados(f.readoutBlock)` de `studio-validate.ts`, exportada se ainda não for).
- Strings (pelo `aira-ux-writing`): diálogo "Tirar {X}?" / "{Y} e {Z} dependem dele e saem juntos." / botão **Tirar {N} componentes**; no popover, sob o nome: "Alimentado pela fase {nome}" ou, em `text-warning`, "Nenhuma fase alimenta"; erro da revisão: "O componente {X} precisa de {Y}, que não está no entregável. · Adicione {Y} ou tire {X}".

- [ ] **Step 1: Testes que falham.** `deliverable-tabs.test.ts`: `escolherModulo` com corpus traz a matriz antes do veredito; `dependentesEscolhidos` da matriz devolve o veredito; `fechoDeDependencias` segue dois níveis. Validação: squad com veredito sem matriz → `erro` em `entregavel.componentes.veredito-do-comite`. `DeliverableView.test.tsx`: tirar a matriz abre o diálogo, confirmar tira os dois; adicionar o veredito traz a matriz; o popover mostra "Nenhuma fase alimenta" para um componente sem fase. `PlanContent.test.tsx`: o mesmo diálogo no bloco 4.

- [ ] **Step 2: Rodar e ver falhar.**

- [ ] **Step 3: Implementar.** Helpers puros primeiro; depois o hook; depois a UI (o `AlertDialog` de dependentes ao lado do de excluir aba; a linha de fase no item de `Disponiveis`).

- [ ] **Step 4: Rodar** os quatro arquivos de teste + typecheck → verde. Registrar as strings no `aira-ux-writing` (`knowledge/plano.md`, entrada de 26/10, e `library.md` se o texto do popover aparecer na aba Entregável).

- [ ] **Step 5: Mensagem proposta**: `feat(web): a Estrutura traz o que o componente requer e diz qual fase o alimenta`.

---

### Task 6: Mover componente é arrastar e soltar

**Files:**
- Modify: `apps/web/src/features/aira-squad/studio/lib/deliverable-tabs.ts` (`moverModulo`), `studio/deliverable/DeliverableStructure.tsx` (linhas do componente e da aba, remoção do botão de mover), `studio/deliverable/use-edicao-da-estrutura.ts`
- Test: `studio/lib/deliverable-tabs.test.ts`, `studio/deliverable/DeliverableView.test.tsx`

**Interfaces:**
- Produces: `moverModulo(abas, slug, paraValue, antesDe?: string)` (sem `antesDe`, no fim da aba; com, antes daquele slug na aba de destino; dentro da mesma aba reordena). `EstruturaProps.onMoverModulo: (slug, paraValue, antesDe?) => void`.
- Gestos: a linha do componente é `draggable`; soltar sobre a linha de outra aba ou sobre o `Adicionar componente` dela põe no fim; soltar sobre a linha de um componente põe antes dele. O slug arrastado mora em estado do componente (não só no `dataTransfer`, que o jsdom não tem); a linha arrastada fica em `opacity-50` e o alvo acende com `bg-accent/10`. O botão de mover e o `DropdownMenu` saem.

- [ ] **Step 1: Testes que falham.** `deliverable-tabs.test.ts`: `moverModulo` com `antesDe` insere na posição; dentro da mesma aba reordena. `DeliverableView.test.tsx`: `fireEvent.dragStart` numa linha, `fireEvent.drop` na linha de outra aba → `deliverableTabs` reflete; `drop` sobre um componente → fica antes dele; o botão `Mover …` não existe mais.

- [ ] **Step 2: Rodar e ver falhar.**

- [ ] **Step 3: Implementar.**

- [ ] **Step 4: Rodar** os testes do editor (`studio/deliverable/`, `studio/plan/PlanContent.test.tsx`) + typecheck → verde; conferir na tela com o Diagnóstico & Ideação (arrastar "Matriz de impacto" para Proposta).

- [ ] **Step 5: Mensagem proposta**: `feat(web): o componente muda de aba arrastando, e o botão de mover sai`. Registrar no `aira-ux-writing` (plano.md, 26/10): "Mover é arrastar; nunca botão".

---

### Task 7: Handoff e mapa

**Files:**
- Create: `docs/handoff-backend/38-entregavel-abas-do-squad.md`
- Modify: `CLAUDE.md` (linha da rota `/canvas/studio/squads/:slug/:tab?`: o bloco 4 edita a Estrutura; a sala desenha por `meta.forma`), `docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md` NÃO se edita (é de outra sessão); a nota 38 aponta para ela.
- Memória: `ai-squad-admin-v2-no-mac.md` (próxima nota livre vira 39) e uma memória de projeto nova sobre o entregável no squad.

- [ ] **Step 1: Escrever a nota 38** no padrão da 35: o que o front do PC manda (`entregavel` no PUT, com exemplo), o que o motor desta branch faz (`_exemplo_montado` pelas abas, `meta.forma`), as cinco regras do grafo, o que o v4 precisa (as linhas de §3.2 da spec que isto cobre e as que não), e o que ficou fora (download `.md`, apresentação, template exclusivo saindo da biblioteca).

- [ ] **Step 2: Atualizar CLAUDE.md e as memórias.**

- [ ] **Step 3: Mensagem proposta**: `docs(handoff): o entregável do squad, abas e forma, para o porte ao v4`.
