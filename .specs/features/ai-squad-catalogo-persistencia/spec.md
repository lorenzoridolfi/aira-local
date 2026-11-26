# Spec — Catálogo de times e experts em Postgres (CRUD real)

**Escopo:** Large/Complex (inverte a decisão de cache do serviço, muda a fonte do `Registry` que
**executa** o motor, 2 tabelas novas, 6 endpoints de escrita, seed do corpus, 2 formulários do web)
**Status:** ✅ **EXECUTADA** (T01–T20, T22, T23 — 2026-07-19, 23 commits em `feat/api-ai-squad`, sem
push). Código verificado por gate automatizado: `api-ai-squad` 261 unit + 93 pg, `web` 700 passed
(8 falhas pré-existentes), `api-gateway` 119 sem alteração. **T21 (UAT) pendente** — exige VPN + LLM
real e não roda no ambiente do agente. Duas tasks (T22, T23) foram **acrescentadas durante a
execução**: o plano tratava "o motor" como um consumidor só, quando execução e triagem leem o
catálogo por portas diferentes. Ver "Critérios de aceite" para o que foi e o que não foi provado.
**Data:** 2026-07-19
**Branch:** `feat/api-ai-squad`
**Fonte da verdade:** leitura direta do código (`apps/api-ai-squad/src`, `apps/api-gateway/src`,
`apps/web/src`) em 2026-07-19. Nenhum documento foi usado como base.
**Antecessoras:** `ai-squad-triagem-dados-reais` (camadas A+B — leitura do catálogo, que criou a
dívida SQTR-24 que esta spec paga) e `ai-squad-sessoes-persistencia` (que criou o schema `ai_squad`,
o engine/pool e a cadeia Alembic que esta spec reusa).
**Spec irmã e independente:** `ai-squad-chat-followup`.

---

## Decisões do usuário (Discuss, 2026-07-19)

| # | Pergunta | Decisão |
|---|---|---|
| **D1** | Onde o catálogo é gravado? | **Postgres, schema `ai_squad`** — reusa pool, migrations e padrão port/adapter das sessões. Descartadas: corpus via git e overlay corpus+banco. |
| **D2** | Alcance da escrita? | **Times e experts, CRUD completo** (criar, editar, excluir nas duas entidades). |
| **D3** | Escopo dos dados? | **Global**, como hoje. Sem coluna de tenant; qualquer edição afeta todos os usuários. |
| **D4** | Convivência corpus × banco? | **Seed único**: o corpus é semeado no banco uma vez e o **banco passa a ser a fonte da verdade**. O corpus vira bootstrap legado, não é mais lido em runtime. |

---

## Contexto (fatos do código, não suposições)

### O caminho de leitura hoje

Não há service intermediário. A cadeia é rota → projeção pura → **estado congelado de boot**:

```
GET /squad/teams        routes/teams.py:42-62
GET /squad/teams/{slug} routes/teams.py:65-77   → 404 em slug desconhecido (:76)
  └─ project_team       adapters/http/projection.py:79-136
       └─ AppState      adapters/http/deps.py:21-60  @dataclass(frozen=True)
            └─ build_registry / build_team_catalog   main.py:88-93 (lifespan, UMA vez)
                 └─ FilesystemContentSource          filesystem_content_source.py:192-200
```

O prefixo `/squad` vem do registro do router (`main.py:147-148`), não do módulo.

O corpus (`CREW_CONTENT`, default `"content"` — `config.py:61`) é markdown com frontmatter YAML:

```
<root>/teams/<slug>/team.md              → TeamManifest   (o diretório é o slug)
<root>/teams/INDEX.md                    → tabela markdown, única fonte de `mission`
<root>/library/agents/*.md               → AgentSpec
<root>/engine-content/{primitives,recipes}/*.md
<root>/library/knowledge/{methods,dossiers}/
```

A chave de indexação é o campo `name:` do frontmatter, **não** o nome do arquivo
(`filesystem_content_source.py:67,91`).

### Os quatro fatos que decidem esta spec

**F1 — O catálogo é cache de boot, e isso é decisão declarada, não acidente.**
Tudo é carregado uma vez no lifespan e guardado num `AppState` **congelado** (`deps.py:21`). O
docstring de `teams.py:3-5` afirma que "as duas rotas são **memória**, sem LLM, sem sessão e sem I/O
de disco por request", e `main.py:90-93` justifica: "ler `teams/INDEX.md` por request seria I/O de
disco numa rota que se propõe a ser leitura de memória". **Não existe** invalidação, TTL nem rota de
reload — recarregar exige restart do processo.
Consequência dura: em Fargate com 2+ tasks, uma escrita atendida pela task A ficaria invisível na
task B até o próximo deploy. **Esta spec inverte F1** — é a mudança mais cara e a mais fácil de
subestimar.

**F2 — O corpo markdown do agente é o prompt dele, e o formulário do web não o coleta.**
`domain/content/agent.py:3-5`, literalmente: "o corpo Markdown (identidade, lente, comportamento por
modo) é prosa parseada à parte pelo loader (Fatia 6), não modelada aqui". No corpus real
(`content/library/agents/agente-teste-2.md`) esse corpo é o texto "Você é o(a) **Agente de Teste
2**… Sua lente: você prioriza…" — é o *system prompt* que o motor injeta
(`application/spawn_agent.py:76,93` via `build_spawn_prompt`).
O `ExpertFormDialog` coleta **apenas** `name`, `role`, `description`, `traits`, `squadIds`
(`ExpertFormDialog.tsx:52-56`). Um expert criado pela tela nasceria **sem persona** — sintaticamente
válido, funcionalmente vazio no momento em que fosse executado.

**F3 — O formulário de time não preenche o que o domínio exige.**
`SquadFormValues` (`SquadFormDialog.tsx:22-28`) coleta `name`, `mission`, `leadId`, `leadTitle`,
`members[{expertId, skillIds}]`. `TeamManifest` (`domain/content/team.py:50-68`) exige, além disso:
`recipe`, `engine`, `library`, `language`, `visual_artifacts`, `project`, `quality_gate`,
`orchestrator{title, persona}`, `deliverables`, `posture`, `overrides` — e `members` com
`{agent, role}`, onde **`role` é string e não existe no formulário** (a tela coleta `skillIds`, que
é outro conceito).
Pior: `recipe` é o que define o **grafo executado** pelo motor. Um time criado sem `recipe` válida
lista bem e quebra ao rodar.

**F4 — O `leadId` e o `keywords` são sempre vazios porque o corpus não tem onde guardá-los.**
`projection.py:129,132`: `leadId` é sempre `null` (o `orchestrator` é `{title, persona}` e não
aponta para um agente do catálogo — `projection.py:93-95`) e `keywords` é sempre `[]`. O formulário
do web **já coleta** `leadId` e o descarta no ciclo seguinte. Ter um banco resolve isso de graça.

### O que já está pronto e é reusável

A spec `ai-squad-sessoes-persistencia` deixou a infraestrutura inteira montada em
`adapters/persistence/`: ORM SQLAlchemy 2.0 com `_SCHEMA = "ai_squad"` (`models.py:34`), engine
async + `async_sessionmaker` com `@lru_cache(maxsize=1)` (`database.py:77-86`), Alembic com
`version_table_schema` e `CREATE SCHEMA IF NOT EXISTS` (`alembic/env.py:44,55-56`), e o padrão
port/adapter com wiring em `dependencies.py` → `AppState`. A cadeia tem **uma** revisão
(`b7e2c41f8a30`, `down_revision = None`).

O gateway **não precisa de nenhuma alteração**: `/squad` é proxy por identidade
(`app.ts:217-226`, `rewritePrefix: '/squad'`), auth é hook global (`plugins/auth.ts:81-91`) e os
headers de identidade já são injetados (`plugins/tenant-context.ts:34-45`). Os verbos novos passam
pelo mesmo caminho dos existentes. O rate limit de 100 req/min já cobre escrita.

---

## O problema real

O enunciado ("persistir o CRUD") sugere trabalho de CRUD. Não é. **Três colisões** só aparecem ao
ler o código, e cada uma é uma decisão de produto, não de implementação:

- **C1 (de F1) — inverter o cache.** Passar a escrever obriga a decidir como a leitura enxerga a
  escrita, num serviço cuja leitura foi deliberadamente desenhada para não tocar I/O.
- **C2 (de F2/F3) — o formulário e o domínio não falam a mesma língua.** Ou a tela passa a coletar
  o que o motor exige (persona do agente, receita do time, papel do membro), ou a escrita produz
  entidades que listam bem e **quebram ao executar**. Persistir o formulário como está seria trocar
  um aviso honesto de "não salva" por um bug silencioso.
- **C3 (de C1+C2) — o `Registry` que executa também precisa ver o banco.** O corpus alimenta dois
  consumidores: as rotas de catálogo **e** o motor (`build_registry`, `main.py:88-93`). Migrar só as
  rotas faria um time criado pela tela aparecer na biblioteca e **não existir** para o motor.

---

## Requisitos

### Store e seed

- **SQCP-01** — Duas tabelas novas no schema `ai_squad`, na mesma cadeia Alembic
  (`down_revision = "b7e2c41f8a30"`): `catalog_teams` e `catalog_experts`. Sem coluna de tenant (D3).
  Colunas de auditoria (`created_at`, `updated_at`, `created_by_sub`, `updated_by_sub`) usando os
  headers de identidade que já chegam (`x-user-sub`).
- **SQCP-02** — A chave natural continua sendo o **slug** (`name` do frontmatter), preservando o
  contrato atual das rotas e dos `expertId`/`id` que o web já usa. Slug é único e imutável após a
  criação; renomear o rótulo altera `title`, não o slug.
- **SQCP-03** — As tabelas guardam **todos** os campos do domínio, incluindo os que a tela não
  coleta hoje (`recipe`, `engine`, `library`, `language`, `quality_gate`, `posture`, `deliverables`,
  `overrides`, e o **corpo markdown/persona** do expert). Nenhum campo do `TeamManifest`/`AgentSpec`
  pode ficar sem lugar, sob pena de o seed perder dado do corpus.
- **SQCP-04** — **Seed idempotente do corpus** (D4): na subida, se a tabela estiver vazia, o corpus
  é lido pelo `FilesystemContentSource` existente e gravado. Reexecutar não duplica nem sobrescreve
  edição do usuário. Com múltiplas tasks subindo juntas, o seed é serializado (advisory lock do
  Postgres) — duas tasks não podem semear em paralelo.
- **SQCP-05** — Após o seed, **o corpus não é mais lido em runtime** para times e experts. Os
  demais componentes (receitas, primitivas, knowledge cards, templates visuais) **continuam vindo do
  corpus** — não estão no escopo desta spec e o motor depende deles.

### Leitura (mudança de comportamento)

- **SQCP-06** — `GET /squad/teams` e `GET /squad/teams/{slug}` passam a ler do banco. O **shape da
  resposta não muda**: `TeamSummary` (`teams.py:27-35`) e o dict de `project_team`
  (`projection.py:124-136`) seguem idênticos, para que o web não precise de mudança de contrato.
- **SQCP-07** — Uma escrita é visível na leitura seguinte, **inclusive em outra task** (F1). Fica
  proibido cache de processo com vida indefinida para times e experts. O custo de I/O por request é
  aceito conscientemente e a justificativa de `teams.py:3-5` e `main.py:90-93` deve ser reescrita —
  deixá-la contradizendo o código é dívida.
- **SQCP-08** — O `Registry` consumido pelo **motor** passa a enxergar as mesmas entidades (C3), de
  forma que um time criado pela tela seja executável sem restart do serviço.

### Escrita

- **SQCP-09** — Seis endpoints novos sob `/squad`: `POST|PUT|DELETE /squad/teams[/{slug}]` e
  `POST|PUT|DELETE /squad/experts[/{slug}]`. Todos com modelo Pydantic de request **e** de response
  — a exceção de `GET /teams/{slug}` devolver `dict[str, Any]` (`teams.py:66,71-72`) não se estende
  à escrita, onde validar entrada é o ponto.
- **SQCP-10** — **Um expert só é criado com persona** (F2). O corpo markdown é campo obrigatório na
  API e vira um textarea obrigatório no `ExpertFormDialog`. Criar expert sem persona é rejeitado com
  422 — não se aceita gravar um agente que o motor não sabe executar.
- **SQCP-11** *(emendado pelo design, achado A1)* — **Um time só é criado com `recipe` válida** (F3),
  resolvida contra as receitas do corpus (`engine-content/recipes/*.md`). A receita **é escolhida na
  tela**, e não um default invisível: `validate_bindings` (`domain/content/bindings.py:16-31`) exige
  que o `role` de cada membro exista nos `roles` da receita, então é a receita que define os papéis
  disponíveis. A versão original deste requisito previa default fixo — inviável.
- **SQCP-12** — Os campos de infraestrutura do `TeamManifest` que são efetivamente constantes no
  corpus (`engine`, `library`, `language`, `visual_artifacts`, `project`) recebem default no
  servidor e **não** aparecem na tela. `recipe` **não** está nesse grupo (SQCP-11).
- **SQCP-13** — `members` grava `{agent, role}` como o domínio exige, com `role` restrito aos
  `roles` da receita do time (SQCP-11). O `role` passa a ser coletado no formulário de time (hoje
  ausente — F3). O `skillIds` da tela continua sendo projeção derivada dos `methods` do agente
  (`projection.py:44`), **não** um campo persistido do membro.
- **SQCP-23** *(novo, achado A2)* — Um registro inválido **não pode derrubar o catálogo**. A
  validação de binding é feita na escrita (422); na montagem do `Registry`, um time inválido é
  isolado com log e os demais sobem. O fail-fast atual (`BindingError` aborta o registry inteiro) é
  correto para corpus curado por MR e inaceitável para dado escrito por usuário.
- **SQCP-14** — `leadId` passa a ser **persistido e devolvido de verdade** (F4), encerrando o
  `null` fixo de `projection.py:129`. O formulário já o coleta; hoje o valor é descartado.
- **SQCP-15** — Escrita exige autenticação (já garantida pelo hook global do gateway) e registra
  autor via `x-user-sub`. Como o catálogo é global (D3), não há checagem de propriedade.

### Exclusão

- **SQCP-16** — Exclusão é **soft delete**. Sessões referenciam `team_slug` como `Text` **sem FK**
  (`models.py`, tabela `ai_squad.sessions`): apagar de verdade deixaria sessões históricas apontando
  para um slug inexistente, quebrando a biblioteca que a spec irmã acabou de construir.
- **SQCP-17** — Entidade excluída some do catálogo (listagem e detalhe → 404) mas continua
  resolvível para leitura de sessões antigas.
- **SQCP-18** — Excluir um expert que é membro de algum time é **bloqueado** com mensagem que nomeia
  os times afetados. A alternativa (remover em cascata dos times) altera times que o usuário não
  pediu para editar.

### Web

- **SQCP-19** — Os handlers de `LibraryView.tsx` (`handleSaveExpert:134`, `handleDeleteExpert:193`,
  `handleSaveSquad:226`, `handleDeleteSquad:241`) deixam de ser `setState` puros e passam a chamar a
  API, com estado de envio, erro e refetch do `useSquadCatalog`.
- **SQCP-20** — O `UnsavedChangesNotice` (`LibraryNotices.tsx:14-20`) é **removido** dos dois
  diálogos (`ExpertFormDialog.tsx:105`, `SquadFormDialog.tsx:114`) — junto com os comentários que o
  justificam. O `MockDataNotice` (Atividades, Personas) **permanece**: aquilo segue mock.
- **SQCP-21** — A cópia local do catálogo em `useState` (`LibraryView.tsx:97-105`) e os dois
  `useEffect` de sincronização deixam de existir como fonte de escrita; o comentário de
  `LibraryView.tsx:100-101` ("as edições vivem aqui e são descartadas") deixa de ser verdade e sai.
- **SQCP-22** — Falha de escrita **não** é silenciosa: erro visível e estado da tela não avança como
  se tivesse salvo. Mantém a regra DR-13/SQTR-25 (falha nunca cai em mock).

---

## Fora de escopo (declarado)

- **DR-1 — Catálogo por tenant.** Decisão D3 fixou global. Reverter depois custa migration de dados.
- **DR-2 — Editar receitas, primitivas e knowledge cards.** Seguem read-only do corpus (SQCP-05).
  Mexer no grafo do motor pela UI é outra spec, com risco próprio.
- **DR-3 — Versionamento/histórico de edição do catálogo.** As colunas de auditoria guardam *quem* e
  *quando* da última escrita, não o histórico. `MOCK_VERSIONS` segue mock.
- **DR-4 — Escrever de volta no corpus git.** Descartado em D1. Após o seed o corpus não é mais
  atualizado pelo produto; divergência corpus↔banco é esperada e não é bug.
- **DR-5 — Aba Atividades e Personas da biblioteca.** Seguem mock, com aviso na tela.
- **DR-6 — Chat de follow-up.** Spec `ai-squad-chat-followup`.

---

## Riscos

- **R1 — Inverter o cache é a maior mudança, e não parece uma (C1/F1).** A leitura do catálogo é
  memória por design declarado em 3 lugares. Trocar por I/O por request muda latência de uma rota
  que a triagem chama. **Mitigação:** medir antes/depois; o payload é pequeno e o pool já existe.
- **R2 — O `Registry` do motor é o ponto de quebra silenciosa (C3/SQCP-08).** Se ele continuar vindo
  do corpus, o time criado pela tela lista e **não roda** — e a falha aparece só na execução, tarde.
  **Mitigação:** teste de integração que cria um time via API e o executa.
- **R3 — Persona vazia (F2/SQCP-10).** Sem obrigar o corpo markdown, os experts criados pela tela
  produzem saída genérica e a causa é invisível. **Mitigação:** 422 na API, campo obrigatório na UI.
- **R4 — Seed concorrente.** Múltiplas tasks subindo juntas podem semear em duplicidade.
  **Mitigação:** advisory lock + idempotência por slug (SQCP-04).
- **R5 — Seed com corpus ausente.** `CREW_CONTENT` é externo ao repo. Se o volume não estiver
  montado no primeiro boot, o seed grava um catálogo vazio e o produto fica sem times — pior que
  falhar. **Mitigação:** seed aborta com erro claro se o corpus não tiver nenhum time, em vez de
  gravar vazio.
- **R6 — Divergência silenciosa após o seed.** Times editados no repo do corpus não chegam mais ao
  produto (DR-4). Precisa ficar escrito onde a equipe do corpus vá ler, não só nesta spec.
- **R7 — `apps/web` não tem `strictNullChecks`** (memória do projeto). Nenhuma verificação desta
  spec pode se apoiar em "o `tsc` vai apontar" — os call-sites que assumem não-nulo passam verde.
  **Mitigação:** teste de componente para os caminhos de erro e carregamento.

---

## Critérios de aceite

1. Criar um time pela biblioteca, recarregar a página e **em outra task/processo** — o time aparece.
2. O time criado pela tela **executa** de ponta a ponta (analyze → plan), sem restart do serviço.
3. Criar um expert sem persona é rejeitado com 422 e a UI impede o envio.
4. Editar e excluir refletem no catálogo; excluir expert membro de time é bloqueado nomeando o time.
5. Excluir um time **não** quebra a biblioteca de sessões que o referenciam.
6. O shape de `GET /squad/teams` e `/squad/teams/{slug}` é byte-a-byte o de hoje, exceto `leadId`,
   que deixa de ser sempre `null`.
7. Segunda subida do serviço não duplica nem sobrescreve o catálogo (seed idempotente).
8. Nenhum `UnsavedChangesNotice` sobra nos diálogos de time e expert.
9. Gates: pytest do `api-ai-squad` (unit + integração com Postgres real, como a spec irmã), vitest do
   `apps/web`, typecheck do web, testes do gateway inalterados (nada muda lá).
