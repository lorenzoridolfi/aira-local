# Perfis da biblioteca vindos do crew_data — Specification

**Escopo:** Large
**Apps:** `apps/api-ai-squad` (rota nova) + `apps/web` (consumo na aba Perfis)
**Depende de:** `crew-data-corpus-entidades` (tabelas `crew_*` + ingestor) e
`crew-corpus-fonte-configuravel` (porta `corpus_source` + `CREW_CORPUS_SOURCE`). Ambas em
`develop`.
**Decisões do usuário:** `context.md` (D-1 a D-4)

---

## Problem Statement

A página `/canvas/library/profiles` **já** carrega do backend real — mas da fonte errada.
Ela consome `GET /squad/catalog/experts`, que lê a tabela `crew.experts`, semeada por
`src/catalog_seed.py`: uma tradução fiel do mock antigo do front
(`apps/web/src/mocks/aira-squad-mock-data.ts`). O corpus de verdade — os 22 agentes de
`crew_data/library/agents/*.md`, que o motor spawna em execução — foi ingerido para outras
tabelas (`crew_agents`, `crew_methods`, `crew_agent_methods`) e **nenhuma rota o expõe**.

O resultado é uma biblioteca que descreve agentes que não existem e descreve errado os que
existem.

## Mapa da divergência (medido em 2026-07-31)

| | `crew.experts` (seed do mock) | `crew_data/library/agents` |
|---|---|---|
| Perfis | 48 | 22 |
| Interseção por slug | 17 batem | 5 não existem no seed |
| Exclusivos | 31 inventados (alimentam a vitrine "preview") | — |
| `design-thinker` | 3 skills curadas | 11 métodos vinculados |
| `especialista-de-setor-telecom` | `kind: expert` | `archetype: stakeholder` |
| `archetype` | `None` em quase todos | sempre preenchido |
| Campos de vitrine | `role`, `traits`, `group`, `sexo`, `idade`, `tone`, `avatarUrl` | nenhum deles |

Os 5 ausentes do seed: `cliente-usuario`, `diretor-financeiro`, `lider-de-operacoes`,
`parceiro-comercial`, `regulador-compliance`. Nenhum tem `.webp` de avatar no front.

## Goals

- [ ] A aba **Perfis** lista exatamente os agentes do corpus (22 hoje), com nome,
      descrição, arquétipo e habilidades vindos de `crew_data/`.
- [ ] As abas **Experts** / **Stakeholders** classificam pelo `archetype` real do corpus,
      não pelo `kind` inventado do seed.
- [ ] Cada perfil mostra os métodos que o agente de fato usa (42 distintos no total), com o
      `purpose` do vínculo como descrição.
- [ ] Zero regressão nas abas **Times**, no Canvas e na Triagem — que seguem no
      `GET /squad/catalog/experts` intocado.
- [ ] Nenhuma resposta expõe `crew_agents.model` nem `crew_agents.persona`.

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar `GET /squad/catalog/experts` | D-1: ele alimenta Times/Canvas/Triagem; mexer ali quebra os 12 squads "preview" e o dono do entregável em sessões antigas |
| Limpar/ajustar os squads "preview" da vitrine | D-1 escolheu a opção que os preserva; virou item de STATE (dívida conhecida) |
| CRUD de perfis no corpus | O corpus é read-only por rota; a ingestão é por script. O CRUD da biblioteca segue em memória, como hoje |
| Aba **Personas Sintéticas** | Continua em `MOCK_PERSONA_GROUPS`; personas não vivem no `crew_data` |
| Dossiês e tensões do agente na UI | O corpus tem (`crew_agent_dossiers`, `crew_agent_tensions`), a UI não tem onde mostrar. Fica para uma onda de UI |
| Avatares `.webp` para os 5 novos | Ativo de design, não de código. DiceBear cobre |

---

## User Stories

### P1: Perfis reais na biblioteca ⭐ MVP

**User Story**: Como usuário da biblioteca de Squads, quero ver na aba Perfis os agentes
que o motor realmente executa, para que a biblioteca deixe de descrever agentes
inexistentes.

**Why P1**: É o pedido. Sem isso a página segue sendo uma vitrine de ficção.

**Acceptance Criteria**:

1. WHEN a página `/canvas/library/profiles` carrega THEN o sistema SHALL listar um card
   por agente do corpus — 22 com o `crew_data` atual — e nenhum dos 31 experts exclusivos
   do seed.
2. WHEN um agente existe no corpus e no seed (17 casos) THEN o card SHALL exibir `name` e
   `description` do corpus, e `role`, `traits`, `group`, `sexo`, `idade`, `tone` e
   `avatarUrl` do seed.
3. WHEN um agente existe só no corpus (5 casos) THEN o card SHALL renderizar com o avatar
   DiceBear e sem `role`/`traits`/`group`, sem erro de render e sem campo obrigatório
   vazio no tipo `Expert`.
4. WHEN um agente é adicionado, renomeado ou removido em `crew_data/library/agents/` e o
   corpus é reingerido THEN a página SHALL refletir a mudança sem alteração de código no
   front.
5. WHEN a leitura do corpus falha THEN a página SHALL mostrar o estado de erro do provider
   (sem fallback silencioso para o seed).

**Independent Test**: abrir `/canvas/library/profiles` e conferir que
`cliente-usuario` aparece (não existe no seed) e `especialista-de-governanca-de-portfolio`
não aparece (existe só no seed).

---

### P1: Experts × Stakeholders pelo arquétipo real ⭐ MVP

**User Story**: Como usuário, quero que as abas Experts e Stakeholders separem os perfis
pelo papel que eles têm no motor, para não consultar um stakeholder achando que é um
executor.

**Why P1**: A classificação de hoje está factualmente errada (`especialista-de-setor-telecom`
é `stakeholder` no corpus e aparece como expert). Corrigir junto evita duas ondas de UAT.

**Acceptance Criteria**:

1. WHEN o `archetype` do agente é `stakeholder` THEN o perfil SHALL aparecer na aba
   **Stakeholders**.
2. WHEN o `archetype` é `expert`, `thinking-lens`, `evaluator` ou `synthesizer` THEN o
   perfil SHALL aparecer na aba **Experts**.
3. WHEN o perfil é exibido THEN o `archetype` do corpus SHALL estar presente no payload
   (o tipo `AgentArchetype` do front já cobre os cinco valores).
4. WHEN um `archetype` desconhecido chega THEN o sistema SHALL classificá-lo como expert e
   não derrubar a página.

**Independent Test**: com o corpus atual, a aba Stakeholders lista exatamente
`cliente-usuario`, `diretor-financeiro`, `especialista-de-setor-financeiro`,
`especialista-de-setor-telecom`, `lider-de-operacoes`, `parceiro-comercial` e
`regulador-compliance` (7).

---

### P1: Habilidades = métodos vinculados ⭐ MVP

**User Story**: Como usuário, quero ver no perfil os métodos que o agente usa de verdade,
para saber o que esperar dele numa sessão.

**Why P1**: Vertical slice — sem as habilidades o card fica vazio e o detalhe do explorer
não tem o que abrir.

**Acceptance Criteria**:

1. WHEN um perfil é aberto THEN o sistema SHALL listar seus métodos vinculados
   (`crew_agent_methods`) na ordem de `ordinal`, com `name` do método e `purpose` do
   vínculo como descrição.
2. WHEN um método tem ícone atribuído em `catalog_seed.py` (36 dos 42) THEN a habilidade
   SHALL reusar esse `SkillIconKey`.
3. WHEN um método não tem ícone atribuído — `affinity-diagram`, `backcasting`,
   `balancing-feedback-loop`, `design-fiction`, `experience-map`,
   `sensorial-brainstorming` — THEN o sistema SHALL usar o ícone definido no mapa desta
   spec.
4. WHEN um método novo aparece no corpus sem entrada no mapa THEN o sistema SHALL cair num
   ícone genérico documentado, e não quebrar o render.
5. WHEN o agente não tem método vinculado THEN o perfil SHALL exibir a lista vazia sem
   erro.

**Independent Test**: abrir `design-thinker` e contar 11 habilidades (hoje mostra 3).

---

### P1: Nenhum vazamento de LLM ⭐ MVP

**User Story**: Como responsável pela plataforma, quero que a rota nova não publique na
internet qual LLM roda cada agente.

**Why P1**: `/squad/*` é servido pelo ALB sem auth. `crew_agents.model` e
`crew_agents.persona` estão a um `.model_dump()` de distância.

**Acceptance Criteria**:

1. WHEN a rota nova responde THEN o payload SHALL **não** conter `model`, `persona`,
   `source_path` nem `content_hash`, em nenhum nível.
2. WHEN a rota nova responde com erro THEN a mensagem SHALL **não** citar provider, modelo
   ou endpoint.
3. WHEN `tests/test_nao_vaza_llm.py` roda THEN ele SHALL cobrir a rota nova.

**Independent Test**: `GET /squad/catalog/profiles` e grep por `haiku`/`sonnet`/`gpt`/
`persona` no corpo — zero ocorrências.

---

### P2: Criação de perfil continua funcionando

**User Story**: Como usuário, quero poder criar um expert/stakeholder pelo botão "+ Criar"
e vê-lo na lista, como funciona hoje.

**Why P2**: Não é o pedido, mas é regressão se quebrar — o CRUD em memória do `LibraryView`
hoje empurra para a mesma coleção que a aba Perfis lê.

**Acceptance Criteria**:

1. WHEN o usuário cria um perfil pelo dialog THEN ele SHALL aparecer na aba correspondente
   ao `kind` escolhido, junto dos perfis do corpus.
2. WHEN o usuário edita ou exclui um perfil criado por ele THEN o comportamento SHALL ser o
   de hoje (em memória, perdido no reload).
3. WHEN o usuário tenta excluir um perfil vindo do corpus THEN o sistema SHALL se comportar
   de forma explícita e documentada (a decidir no design: bloquear ou remover só da sessão).

**Independent Test**: criar "Teste QA" como stakeholder e confirmar que ele aparece na aba
Stakeholders ao lado de `cliente-usuario`.

---

## Edge Cases

- WHEN o corpus está vazio (banco sem ingestão) THEN a página SHALL mostrar lista vazia com
  mensagem, **não** cair no seed.
- WHEN `CREW_CORPUS_SOURCE=files` e `crew_data/` não existe no container THEN a rota SHALL
  falhar alto (503/500 já convencionado), sem degradar em silêncio.
- WHEN um agente do corpus tem slug que colide com um id `custom-*` criado pelo usuário
  THEN a lista SHALL manter os dois distinguíveis (o `uniqueCustomId` já resolve na
  criação; verificar contra a lista nova).
- WHEN um `crew_agent_methods.method_slug` aponta para método inexistente THEN a FK real
  (`RESTRICT`) impede o estado; se acontecer via `CREW_CORPUS_SOURCE=files`, a habilidade
  SHALL ser omitida e logada.
- WHEN a aba **Times** é aberta THEN ela SHALL continuar resolvendo membros por
  `catalog.experts` (os 48), sem perder nenhum membro de squad preview.

---

## Requirement Traceability

| ID | Story | Fase | Status |
|---|---|---|---|
| LPCD-01 | P1: Perfis reais — lista só o corpus | Implementado | Verified |
| LPCD-02 | P1: Perfis reais — merge de campos de vitrine por slug | Implementado | Verified |
| LPCD-03 | P1: Perfis reais — agente só-corpus renderiza com DiceBear | Implementado | Verified |
| LPCD-04 | P1: Perfis reais — reingestão reflete sem mudar código | Implementado | Verified |
| LPCD-05 | P1: Perfis reais — erro sem fallback silencioso | Implementado | Verified |
| LPCD-06 | P1: Arquétipo — stakeholder na aba certa | Implementado | Verified |
| LPCD-07 | P1: Arquétipo — demais arquétipos na aba Experts | Implementado | Verified |
| LPCD-08 | P1: Arquétipo — desconhecido não derruba | Implementado | Verified |
| LPCD-09 | P1: Habilidades — métodos vinculados na ordem | Implementado | Verified |
| LPCD-10 | P1: Habilidades — reuso dos 36 ícones existentes | Implementado | Verified |
| LPCD-11 | P1: Habilidades — mapa dos 6 novos + genérico | Implementado | Verified |
| LPCD-12 | P1: Segurança — payload sem model/persona | Implementado | Verified |
| LPCD-13 | P1: Segurança — erro não cita provider/modelo | Implementado | Verified |
| LPCD-14 | P1: Segurança — test_nao_vaza_llm cobre a rota nova | Implementado | Verified |
| LPCD-15 | P2: CRUD em memória preservado | Implementado | Verified |
| LPCD-16 | Edge: aba Times sem regressão | Implementado | Verified |

**Coverage:** 16 total, 16 mapeados para tasks (`tasks.md`), 0 órfãos ✅

---

## Success Criteria

- [ ] `/canvas/library/profiles` lista 22 perfis; `cliente-usuario` presente,
      `especialista-de-governanca-de-portfolio` ausente.
- [ ] Aba Stakeholders lista 7 perfis (os `archetype: stakeholder` do corpus).
- [ ] `design-thinker` mostra 11 habilidades.
- [ ] `GET /squad/catalog/profiles` não contém `model`/`persona`/`source_path`/
      `content_hash`; `test_nao_vaza_llm.py` cobre a rota.
- [ ] Aba Times e Canvas sem regressão: mesmos membros de squad de antes.
- [ ] Suíte do `apps/web` verde; suíte do `api-ai-squad` com as **mesmas 22 falhas
      ambientais pré-existentes** (comparação por id de teste, não por contagem).
