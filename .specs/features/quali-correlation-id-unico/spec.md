# Spec — `correlation_id` único para todas as etapas da pesquisa qualitativa

> Serviço: `apps/api-personas-sinteticas-quali` (+ contrato no `apps/web`)
> Branch de origem: `feat_token`
> Escopo: **Large** (multi-componente, migração de banco, mudança de contrato, estado novo em Redis)
> Antecede: `.specs/features/llm-usage-cobertura-total` — esta spec **reverte a D-02** daquela

## Contexto

A cobertura de `llm_usage` na pesquisa qualitativa está completa: as cinco etapas medem e
publicam no ledger. O problema é de **agregação**, não de cobertura.

Hoje uma pesquisa tem **dois** `correlation_id`:

| Etapa | `operation` | `correlation_id` hoje |
| --- | --- | --- |
| Q1 | `quali_questionnaire` | `setup_id` (cunhado pelo front) |
| Q2 | `quali_interview_persona` | `entrevista_id` |
| Q3 | `quali_synthesis_block` | `entrevista_id` |
| Q4 | `quali_synthesis_question` | `entrevista_id` |
| Q5 | `quali_synthesis_overall` | `entrevista_id` |

A ponte é a coluna `personas.entrevistas.setup_correlation_id`, e toda pergunta de auditoria
exige um join entre schemas (ver `spec.md:259` da feature anterior).

A causa raiz é de **ordem temporal**: o roteiro é gerado antes de a entrevista existir, então Q1
não tem `entrevista_id` para usar. O `entrevista_id` nasce em `entrevistas.py:89` e `:113`
(`str(uuid4())`) no momento em que a pesquisa começa.

Esta feature inverte a ordem: **o id nasce no início do setup**, cunhado pelo servidor, e a
entrevista depois *adota* esse id em vez de gerar um novo.

```
POST /personas/pesquisas/setup  ->  { "pesquisa_id": "abc-123" }    <- servidor cunha + registra
        |
        +--> /questionarios/gerar (xN regeneracoes)   correlation_id = abc-123
        |
        +--> /entrevistas/v2/gerar                    entrevista_id  = abc-123
                                                       (adotado do body)
```

Q1 a Q5 passam a compartilhar um id. A query de auditoria vira um `WHERE correlation_id = ?`.

---

## Estado atual — o que já existe e é reaproveitado

| Peça | Onde | Uso nesta feature |
| --- | --- | --- |
| `generation_usage_scope` | `application/llm_usage_context.py:64` | inalterado — só muda o valor passado |
| `stream_com_escopo_de_uso` | `application/llm_usage_context.py:122` | inalterado |
| `_correlation_id()` | `adapters/http/routes/questionarios.py:25-35` | passa a validar `pesquisa_id` |
| `entrevista_id` como parâmetro | `entrevistas.py:71,89,113` → service | ponto de adoção do id do body |
| Singleton Redis async | `adapters/messaging/redis_provider.py:16` | cliente do store de setup |
| Padrão chave+TTL | `sse_ticket_ttl_seconds`, `gerar_direto_ticket_ttl_seconds` (`config.py`) | modelo para `pesquisa_setup_ttl_seconds` |
| `setup-session.ts` | `apps/web/src/features/quali-research/services/` | cache de módulo vira `Map` por grupo |

### Bug pré-existente que esta feature corrige

`useCriarQuestionario` gera roteiro para **todos** os grupos sob um `setup_id` só
(`use-criar-questionario.ts:40-49`), mas `use-iniciar-pesquisa.ts:118` chama `resetSetupId()` no
`finally`. Iniciar a pesquisa de um segundo grupo cunha um `setup_id` novo, **sem nenhum evento
`quali_questionnaire` embaixo** — o `setup_correlation_id` da segunda pesquisa aponta para o vazio.
Ver D-02 em `context.md`.

---

## Decisões tomadas (discuss)

| ID | Decisão | Consequência |
| --- | --- | --- |
| D-01 | O **backend** cunha o id, não o front | Endpoint novo; `entrevistas.id` deixa de ser controlável pelo cliente |
| D-02 | Um id **por grupo**, não por sessão de setup | Front guarda `Map<grupoId, pesquisaId>`; reset deixa de ser global |
| D-03 | Id registrado em **Redis**, validado e marcado na adoção | Estado novo; caminho de degradação quando Redis falha (RN-009) |
| D-04 | Coluna `setup_correlation_id` **removida** na mesma entrega | Perde auditoria de setup das pesquisas antigas; mitigado por RN-011 + ordem de deploy |
| D-05 | A chave **vive até a pesquisa terminar** e é apagada lá; TTL vira rede de segurança (7 d) | Encerramento explícito em dois pontos (fim da síntese, descarte da review) + `DELETE` novo |

Detalhe e alternativas descartadas em `context.md`.

---

## Goals

1. Uma pesquisa qualitativa SHALL ter **um** `correlation_id` cobrindo Q1 a Q5.
2. A auditoria de custo de uma pesquisa SHALL ser um `WHERE correlation_id = ?`, sem join.
3. O custo do roteiro de um grupo SHALL ficar na pesquisa daquele grupo (corrige o caso multi-grupo).
4. O id da entrevista SHALL permanecer sob controle do servidor, apesar de trafegar pelo cliente.
5. Nenhum caminho novo SHALL poder impedir o usuário de gerar roteiro ou iniciar pesquisa.
6. A chave de setup no Redis SHALL terminar por **evento** — pesquisa concluída ou setup
   descartado — e não por prazo; a expiração por tempo SHALL ser só rede de segurança.

## Out of Scope

- Fluxos de **geração de personas** (G1–G7) — já corretos, nada muda.
- Fluxo v1 por upload (`POST /personas/entrevistas/iniciar`) — não tem setup; continua cunhando
  `uuid4()` local (`entrevistas.py:71-73`).
- `POST /personas/entrevistas/{id}/sintetizar` — já usa o `entrevista_id` do path
  (`entrevistas.py:168`); fica correto automaticamente.
- Schema do `api-app` — `llm_usage_events.correlation_id` continua `String?` livre.
- **Backfill** de pesquisas antigas — impossível por definição (D-04).
- Telas de consumo (`settings-usage-route`, `usage-monitoramento-clientes`) — não verificado se
  filtram por `correlation_id`; fora desta entrega.
- Métrica/alerta de `pesquisa_id` rejeitado — só log estruturado aqui.

---

## Requisitos

> RN-020 a RN-023 são acréscimo posterior (D-05) e por isso aparecem fora da ordem
> numérica: ficam na seção "Encerramento da chave", entre a adoção e a remoção da ponte,
> que é onde pertencem cronologicamente.

### Cunhagem do id *(D-01, D-03)*

- **RN-001** — SHALL existir `POST /personas/pesquisas/setup`, autenticado pelos mesmos
  `Depends(get_current_user_id)` + `Depends(get_resolved_tenant_id)` das demais rotas, recebendo
  `grupo_id: str` e devolvendo `{"pesquisa_id": "<uuid4>"}`. O id SHALL ser gerado no servidor.
- **RN-002** — O endpoint SHALL registrar a chave `pesquisa_setup:{pesquisa_id}` com valor
  `tenant_id` e TTL de `settings.pesquisa_setup_ttl_seconds` (default **604800**, 7 dias). O TTL
  **não** é o prazo de uso do id: o ciclo de vida normal da chave termina em `DEL` explícito — no
  fim da pesquisa (RN-020) ou no descarte da review (RN-022). Ele existe só como rede de segurança
  para quando nenhum dos dois chega (aba fechada, processo derrubado, requisição perdida),
  evitando chave imortal sem impor prazo à sessão de setup.
- **RN-003** — Falha do Redis no registro SHALL degradar para `200` com o id devolvido normalmente
  e um `logger.warning("pesquisa_setup_registro_falhou")`. Rationale: o registro serve à auditoria,
  não à autorização — não pode bloquear o setup (Goal 5). O id simplesmente não será adotado depois
  (RN-009), e o comportamento recai no de hoje.

### Correlação na geração do roteiro *(D-02)*

- **RN-004** — `GerarQuestionarioPayload` SHALL trocar `setup_id` por `pesquisa_id: Optional[str]`.
- **RN-005** — `_correlation_id()` (`questionarios.py:25`) SHALL continuar **nunca levantando**:
  `pesquisa_id` ausente ou não-UUID → `uuid4()` de fallback.
- **RN-006** — `/questionarios/gerar` SHALL **NÃO** consultar o Redis. O id aqui só agrupa custo;
  exigir registro válido faria uma chave ausente — Redis fora, setup já descartado, rede de
  segurança vencida — impedir a geração do roteiro. A validação forte
  acontece só onde o id vira PK (RN-008). Esta assimetria é deliberada — oposta à assimetria
  acidental de hoje, em que a rota validava e a persistência não.

### Adoção do id pela entrevista *(D-01, D-03)*

- **RN-007** — `IniciarEntrevistaV2Body` SHALL trocar `setup_id` por `pesquisa_id: Optional[str]`.
  `GerarEntrevistaBody` herda.
- **RN-008** — `/entrevistas/v2/iniciar` e `/entrevistas/v2/gerar` SHALL adotar o `pesquisa_id`
  como `entrevista_id` **e** `correlation_id` somente quando as três condições valerem:
  1. é UUID válido;
  2. a chave `pesquisa_setup:{id}` existe **e** seu valor é o `tenant_id` da requisição;
  3. não existe entrevista com esse id.
- **RN-009** — Qualquer condição de RN-008 falhando — inclusive erro de Redis — SHALL cair em
  `str(uuid4())` local, **sem erro para o usuário**, com `logger.warning("pesquisa_id_rejeitado")`
  incluindo o motivo. Rationale: essa degradação é *fail-safe* nos dois eixos. Não confia em id
  não verificado (fecha D-01/D-03) e não cria caminho de erro novo (Goal 5). O efeito de uma
  rejeição é voltar ao comportamento de hoje: custo de setup separado.
- **RN-010** — A adoção SHALL **marcar** a chave como adotada atomicamente, sem apagá-la: um
  compare-and-set de operação única (script Lua ou equivalente) que troca o valor `tenant_id` por
  `adotado:{tenant_id}` **somente** quando o valor corrente é exatamente o `tenant_id` da
  requisição, renovando o TTL de RN-002. O CAS SHALL rodar na borda HTTP, antes de abrir o stream,
  e SHALL falhar — caindo em RN-009 — quando o valor corrente já for `adotado:*` ou de outro
  tenant. Rationale: o uso único continua garantido, dois inícios concorrentes têm um perdedor
  determinístico e a violação de PK (`models.py:103`) não acontece; mas a chave **sobrevive à
  adoção**, porque quem a encerra agora é o fim da pesquisa (RN-020). `GET` seguido de `SET` não
  serve — reabre exatamente a corrida que o `GETDEL` fechava.

### Encerramento da chave *(D-05)*

- **RN-020** — Ao fim da pesquisa a chave SHALL ser apagada (`DEL pesquisa_setup:{id}`). "Fim" é o
  término do stream que fecha a síntese geral: `/entrevistas/v2/gerar` (geração → síntese →
  síntese geral → resultado, `sintese_service.py:332-372`) e `/entrevistas/{id}/sintetizar` (fim
  do caminho de duas etapas iniciado por `/entrevistas/v2/iniciar`). O `DEL` SHALL rodar num
  `finally` do stream, na borda HTTP, cobrindo também término por erro e desconexão do cliente.
  `/entrevistas/v2/iniciar` sozinho SHALL **NÃO** apagar a chave — ali a pesquisa ainda não acabou.
- **RN-021** — O `DEL` de RN-020 SHALL ser fail-safe: erro de Redis vira
  `logger.warning("pesquisa_setup_encerramento_falhou")`, nunca erro ao usuário nem evento de erro
  no stream (Goal 5). A chave remanescente expira pelo TTL de RN-002.
- **RN-022** — SHALL existir `DELETE /personas/pesquisas/setup/{pesquisa_id}`, autenticado como
  RN-001, que remove a chave **somente** quando o valor corrente é o `tenant_id` da requisição —
  isto é, setup ainda não adotado. Chave inexistente, de outro tenant ou já `adotado:*` → no-op
  com `204`, nunca erro. Rationale: este é o caminho de limpeza do setup abandonado (roteiro
  gerado, pesquisa nunca iniciada). Apagar chave já adotada tiraria uma pesquisa em curso do
  controle de RN-020, sem ganho nenhum.
- **RN-023** — Descartar a review (`ReviewContext.tsx:203`) SHALL chamar o `DELETE` de RN-022 para
  cada id ainda no `Map`, antes de limpá-lo. O reset por grupo do início da pesquisa (RN-016)
  SHALL **NÃO** chamar o `DELETE`: aquele id já está adotado e é RN-020 quem o encerra. As chamadas
  SHALL ser best-effort — falha é ignorada e não bloqueia o descarte.

### Remoção da ponte antiga *(D-04)*

- **RN-011** — Antes do drop, os pares existentes SHALL ser exportados
  (`id`, `setup_correlation_id` de `personas.entrevistas` onde a coluna não é nula). Passo
  operacional obrigatório: é a única cópia do vínculo depois da migration.
- **RN-012** — Nova revision Alembic `p6i7d8e9f0a1` (revises `o5h6c7d8e9f0`) SHALL remover
  `personas.entrevistas.setup_correlation_id`. `upgrade` idempotente (checa a coluna antes, como
  `o5h6c7d8e9f0` faz); `downgrade` recria a coluna nullable — **sem** restaurar dados.
- **RN-013** — `models.py:114`, `domain/entities.py:87` e os dois lados de `mappers.py:131,149`
  SHALL perder o campo. `repositories.py` não referencia a coluna por nome — nada a mudar lá.
- **RN-014** — A migration SHALL ser aplicada **somente depois** de o front estar em produção.
  Rodá-la antes abre uma janela em que nem a coluna nem o id unificado existem, e nessa janela o
  custo de setup é irrecuperável.

### Frontend *(D-02)*

- **RN-015** — `setup-session.ts` SHALL trocar o singleton `let setupId` por
  `Map<grupoId, pesquisaId>`, populado por `POST /personas/pesquisas/setup`. A função SHALL ser
  assíncrona e memoizar por grupo — uma chamada por grupo por sessão, não por regeneração.
- **RN-016** — O reset SHALL ser **por grupo**: ao iniciar a pesquisa do grupo A
  (`use-iniciar-pesquisa.ts:118`), apenas a entrada de A é limpa. Os ids dos outros grupos SHALL
  sobreviver — é isso que faz o roteiro do grupo B continuar ligado à pesquisa de B. Descartar a
  review (`ReviewContext.tsx:203`) SHALL limpar o mapa inteiro.
- **RN-017** — `use-criar-questionario.ts:38,47` SHALL resolver o id **dentro** do `objectives.map`,
  por grupo. `use-iniciar-pesquisa.ts:77` SHALL enviar o id do grupo em `args.scope`.
- **RN-018** *(P2)* — Com o id conhecido de antemão, `capturedEntrevistaId`
  (`use-iniciar-pesquisa.ts:70,86-88,110`) torna-se redundante e SHALL ser removido; a navegação
  passa a usar o id já em mãos.

### Regressão

- **RN-019** — `tests/unit/test_setup_correlation_id.py` SHALL ser substituído por um teste que
  roda o fluxo quali completo e assevera **um único** `correlation_id` cobrindo as cinco
  operações. O teste antigo protegia a D-02 revertida; removê-lo sem substituto deixaria a
  regressão desprotegida.

---

## User Stories

### P1: Auditoria de uma pesquisa numa query só ⭐ MVP

**Como** quem audita consumo de LLM, **quero** somar o custo de uma pesquisa filtrando por um id,
**para** não depender de join entre schemas nem de coluna de ponte.

**Acceptance**

1. WHEN uma pesquisa é criada pelo fluxo novo THEN os eventos `quali_questionnaire`,
   `quali_interview_persona`, `quali_synthesis_block`, `quali_synthesis_question` e
   `quali_synthesis_overall` SHALL compartilhar um `correlation_id`.
2. WHEN o roteiro é regenerado 3 vezes antes de aprovar THEN os 3 eventos `quali_questionnaire`
   SHALL cair no mesmo `correlation_id` da pesquisa que nasceu dele.
3. WHEN a pesquisa tem 5 personas, 3 blocos e 10 perguntas THEN SHALL haver 5 + 3 + 10 + 1 = 19
   eventos sob o id, além dos `quali_questionnaire` do setup.

**Independent Test**: agrupar `llm_usage_events` por `operation` filtrando por
`correlation_id = <pesquisa_id>` devolve as cinco operações — sem join.

### P1: Custo do roteiro atribuído ao grupo certo ⭐ MVP

**Como** analista que monta pesquisa para vários grupos, **quero** que o custo do roteiro de cada
grupo fique na pesquisa daquele grupo.

**Acceptance**

1. WHEN o setup gera roteiro para 3 grupos THEN SHALL haver 3 `pesquisa_id` distintos, um por grupo.
2. WHEN a pesquisa do grupo A é iniciada THEN os ids dos grupos B e C SHALL continuar válidos.
3. WHEN a pesquisa do grupo B é iniciada depois THEN ela SHALL adotar o id de B, e o custo do
   roteiro de B SHALL estar sob esse id.
4. WHEN a review é descartada THEN todos os ids SHALL ser esquecidos.

### P1: Id da entrevista continua sob controle do servidor ⭐ MVP

**Como** responsável pelo serviço, **quero** que um cliente não escolha a PK da entrevista.

**Acceptance**

1. WHEN o body traz `pesquisa_id` não registrado no Redis THEN a rota SHALL cunhar `uuid4()` local,
   responder normalmente e logar `pesquisa_id_rejeitado`.
2. WHEN o body traz um `pesquisa_id` registrado para **outro** tenant THEN SHALL ser rejeitado
   igual ao item 1.
3. WHEN o body traz um `pesquisa_id` que já é entrevista THEN SHALL ser rejeitado igual ao item 1 —
   nunca `500` por violação de PK.
4. WHEN o `pesquisa_id` é adotado THEN a chave SHALL ser marcada como `adotado:{tenant_id}`, e um
   segundo início com o mesmo id SHALL cair no item 1.
5. WHEN o Redis está fora THEN todos os inícios SHALL cair no item 1 — pesquisa funciona, custo do
   setup fica separado.

### P1: A chave de setup tem fim determinado ⭐ MVP

**Como** responsável pelo serviço, **quero** que o vínculo setup↔pesquisa acabe quando a pesquisa
acaba, **para** não depender de um prazo arbitrário nem deixar lixo no Redis.

**Acceptance**

1. WHEN a síntese geral termina THEN a chave `pesquisa_setup:{id}` SHALL ter sido apagada.
2. WHEN a pesquisa termina em erro, ou o cliente desconecta no meio THEN a chave SHALL ser apagada
   do mesmo jeito (o `finally` do stream).
3. WHEN a review é descartada com ids nunca adotados THEN as chaves desses ids SHALL ser apagadas.
4. WHEN o `DEL` falha por erro de Redis THEN o usuário SHALL não ver erro algum, e a chave SHALL
   sumir pelo TTL de segurança.
5. WHEN um setup não é adotado nem descartado THEN a chave SHALL expirar em 7 dias — e nunca antes.

**Independent Test**: rodar um fluxo completo e conferir que `KEYS pesquisa_setup:*` volta vazio,
sem esperar TTL nenhum.

### P1: Nenhum caminho novo bloqueia o usuário ⭐ MVP

**Acceptance**

1. WHEN o endpoint de setup falha ao registrar no Redis THEN SHALL responder `200` com o id.
2. WHEN o `pesquisa_id` chega ausente ou malformado em `/questionarios/gerar` THEN o roteiro SHALL
   ser gerado, com `correlation_id` de fallback.
3. WHEN a chave sumiu entre o setup e o início da pesquisa — TTL de segurança vencido ou descarte
   prévio — THEN a pesquisa SHALL rodar normalmente (item 1 da story anterior).
4. WHEN um front antigo (sem `pesquisa_id`) chama os endpoints THEN tudo SHALL funcionar como hoje.

### P2: Front não depende do evento `iniciada` para saber o id

**Acceptance**

1. WHEN a pesquisa é iniciada THEN a navegação para `/quali/{id}/research` SHALL usar o id já
   conhecido, sem esperar o evento SSE.
2. `capturedEntrevistaId` SHALL deixar de existir.

---

## Contratos afetados

### Backend — `api-personas-sinteticas-quali`

| Arquivo | Mudança |
| --- | --- |
| `adapters/http/routes/pesquisas.py` | **novo** — `POST /personas/pesquisas/setup` (RN-001) e `DELETE .../setup/{pesquisa_id}` (RN-022) |
| `adapters/messaging/pesquisa_setup_store.py` | **novo** — registrar, adotar (CAS), encerrar, descartar (RN-002, RN-010, RN-020, RN-022) |
| `config.py` | `pesquisa_setup_ttl_seconds: int = 604800` |
| `adapters/http/schemas.py:146,162` | `setup_id` → `pesquisa_id` nos dois payloads |
| `adapters/http/routes/questionarios.py:25-35,47` | `_correlation_id(payload.pesquisa_id)` |
| `adapters/http/routes/entrevistas.py:89,113` | adoção do id com validação (RN-008 a RN-010) + `finally` de encerramento em `/v2/gerar` (RN-020) |
| `adapters/http/routes/entrevistas.py:155-170` | `finally` de encerramento no `sintetizar` (RN-020) |
| `application/entrevista_service.py:616,626,708,716` | param `setup_id` sai; `setup_correlation_id` sai |
| `application/sintese_service.py:344,350` | param `setup_id` sai |
| `adapters/persistence/models.py:114` | coluna sai |
| `domain/entities.py:87` | campo sai |
| `adapters/persistence/mappers.py:131,149` | campo sai dos dois lados |
| `alembic/versions/p6i7d8e9f0a1_*.py` | **novo** — drop da coluna (RN-012) |
| `main.py` | registrar o router novo |
| `scripts/smoke_quali_token_usage.py` | conferir id único em vez de `setup_correlation_id` |

### Frontend — `apps/web`

| Arquivo | Mudança |
| --- | --- |
| `features/quali-research/services/setup-session.ts` | singleton → `Map` por grupo, async (RN-015, RN-016) |
| `features/quali-research/services/pesquisas-api.ts` | **novo** — cliente do `POST` e do `DELETE` de setup |
| `features/quali-research/hooks/use-criar-questionario.ts:38,47` | id por grupo dentro do `map` |
| `features/quali-research/services/questionario-api.ts:9` | `setup_id` → `pesquisa_id` |
| `features/research/services/entrevistas-gerar-sse.ts:12,77,87-88` | `setupId` → `pesquisaId` |
| `features/forms/hooks/use-iniciar-pesquisa.ts:77,118` | envia id do grupo; reset por grupo |
| `features/forms/hooks/use-iniciar-pesquisa.ts:70,86-88,110` | *(P2)* remove `capturedEntrevistaId` |
| `providers/ReviewContext.tsx:203` | limpa o mapa inteiro, chamando o `DELETE` de cada id antes (RN-023) |

---

## Riscos e armadilhas técnicas

| Risco | Mitigação |
| --- | --- |
| **Janela entre deploy do backend e do front** — nem coluna nem id unificado | RN-014: migration por último, depois do front em produção |
| **Perda da auditoria de setup das pesquisas antigas** (custo aceito em D-04) | RN-011: exportar os pares antes do drop |
| **Dois inícios concorrentes com o mesmo id** → violação de PK e `500` | RN-010: CAS atômico marcando `adotado:`, uso único |
| **Chave órfã** de pesquisa que morre de forma anômala (processo derrubado antes do `finally`) | TTL de 7 dias como rede de segurança (RN-002); a chave órfã é inofensiva — nada a lê depois da adoção |
| **`GET` + `SET` no lugar do CAS atômico** — dois inícios concorrentes reivindicam o mesmo id → violação de PK | RN-010 exige operação única (Lua); teste de adoção concorrente |
| **`DELETE` de RN-022 apagando chave de pesquisa em curso** | RN-022 só apaga quando o valor é o `tenant_id` (não adotado); RN-023 proíbe chamá-lo no reset por grupo |
| **Redis fora derruba a pesquisa** | RN-003 e RN-009: fail-safe nas duas pontas, nunca erro ao usuário |
| **Validar Redis no `/questionarios/gerar`** bloquearia gerar roteiro com TTL expirado | RN-006: proibido por requisito, com rationale |
| **Remover `test_setup_correlation_id.py` sem substituto** deixa a regressão nua | RN-019: teste de id único obrigatório na mesma task |
| **Front antigo em produção durante a transição** | `pesquisa_id` opcional; campo desconhecido (`setup_id`) é ignorado pelo Pydantic |
| **`reset` global sobrevivendo no front** anularia o ganho de D-02 | RN-016 + AC 2/3 da story de multi-grupo |

---

## Verificação

| Nível | O que cobre | Comando |
| --- | --- | --- |
| Unit (py) | Cunhagem, registro, CAS de adoção, encerramento no `finally`, `DELETE` do abandonado, as 3 condições de adoção, fallback fail-safe, id único nas 5 operações | `cd apps/api-personas-sinteticas-quali && .venv/Scripts/pytest -q` |
| Integration (py) | Migration de drop, entrevista sem a coluna | `PERSONAS_QUALI_TEST_DB=... .venv/Scripts/pytest -m pg -q` |
| Smoke E2E | Fluxo real conferindo um `correlation_id` cobrindo Q1–Q5 | `python scripts/smoke_quali_token_usage.py` |
| Web | Id por grupo, reset por grupo, envio do `pesquisa_id` | `cd apps/web && npx vitest run` |

Gate default do serviço: **412 coletados — 330 passed / 82 skipped / 0 failed**
(`.specs/codebase/TESTING.md`). Os testes novos SHALL rodar **sem banco e sem Redis** (dublê do
store), mantendo o gate verde sem `PERSONAS_QUALI_TEST_DB`.

---

## Rastreabilidade

| Requisito | User Story | Verificação |
| --- | --- | --- |
| RN-001, RN-002 | Auditoria numa query só | Unit da rota de setup |
| RN-003 | Nenhum caminho bloqueia AC1 | Unit — Redis levanta, rota responde 200 |
| RN-004, RN-005, RN-006 | Nenhum caminho bloqueia AC2/3 | Unit de `_correlation_id` |
| RN-007, RN-008 | Id sob controle do servidor AC1–3 | Unit das 3 condições |
| RN-009 | Id sob controle do servidor AC1–5 | Unit de cada motivo de rejeição |
| RN-010 | Id sob controle do servidor AC4 | Unit — segundo início cai no fallback |
| RN-020, RN-021 | Chave com fim determinado AC1, AC2, AC4 | Unit — stream normal, stream com erro, store levantando |
| RN-022 | Chave com fim determinado AC3 | Unit — apaga não adotada; no-op em adotada/outro tenant |
| RN-023 | Chave com fim determinado AC3 | Web unit — descarte chama `DELETE`; reset por grupo não chama |
| RN-011, RN-014 | — | Passo operacional; checklist da task |
| RN-012, RN-013 | Auditoria numa query só | Integration `-m pg` |
| RN-015, RN-016, RN-017 | Custo do roteiro no grupo certo AC1–4 | Web unit |
| RN-018 | P2 front sem evento `iniciada` | Web unit |
| RN-019 | Auditoria numa query só AC1 | Unit — id único nas 5 operações |
