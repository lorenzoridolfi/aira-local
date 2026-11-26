# `correlation_id` único na pesquisa qualitativa — Tasks

> Spec: `spec.md` (RN-001 a RN-023) · Decisões: `context.md` (D-01 a D-05)
> Serviço: `apps/api-personas-sinteticas-quali` + `apps/web`
> 14 tasks, 6 fases. Gate default do serviço: **330 passed / 82 skipped / 0 failed**.

## Desenho embutido (decisões que valem para todas as tasks)

1. **Fail-safe é a regra, não a exceção.** Nenhum caminho novo pode devolver erro ao usuário.
   Registro no Redis falhou? Devolve o id. Id inválido/expirado/roubado/duplicado? Cunha um
   `uuid4()` local e segue. O único efeito de qualquer falha é o custo do setup ficar separado —
   exatamente o comportamento de hoje. Ver RN-003 e RN-009.
2. **Assimetria de validação é intencional.** `/questionarios/gerar` **não** consulta o Redis
   (RN-006); só as rotas de entrevista consultam, porque só nelas o id vira PK. Se você se pegar
   "consertando" essa assimetria, releia o rationale antes.
3. **A chave não morre na leitura — morre no fim da pesquisa.** A adoção **marca** (CAS atômico
   `tenant_id` → `adotado:{tenant_id}`, RN-010), não apaga. Quem apaga é o `finally` do stream que
   fecha a síntese geral (RN-020) e o `DELETE` do descarte da review (RN-022). `GET` + `SET` no
   lugar do CAS reabre a corrida de dois inícios concorrentes → violação de PK.
4. **A migration é a última coisa a rodar** (RN-014), depois do front em produção. Ela é a única
   task com dependência de *deploy*, não de código.
5. **Testes novos rodam sem banco e sem Redis.** Dublê do store, como os testes de usage já fazem
   com o LLM (`tests/fakes.py::SpyUsageLLMClient`). O gate default não pode passar a exigir infra.
6. **O TTL é rede de segurança, não prazo** (D-05). São 7 dias, e nenhum teste deve depender dele
   para provar que a chave sumiu — o que se testa é o `DEL` explícito.

## Test matrix

| Task | Unit (py) | Integration `-m pg` | Web | Smoke |
| --- | --- | --- | --- | --- |
| T1 | default do settings | — | — | — |
| T2 | registrar, adotar (CAS), encerrar, descartar, erro de Redis | — | — | — |
| T3 | `POST`: 200 + id UUID, auth, Redis fora → 200; `DELETE`: 204 e no-op | — | — | — |
| T4 | `pesquisa_id` válido/ausente/malformado; 3 chamadas mesmo id | — | — | — |
| T5 | as 3 condições de RN-008 + cada motivo de rejeição + marca `adotado:` | — | — | — |
| T14 | `DEL` no fim do stream, no erro e com store levantando | — | — | — |
| T6 | **id único nas 5 operações** (RN-019) | — | — | — |
| T7 | — | — | map por grupo, memoização | — |
| T8 | — | — | 1 chamada por grupo | — |
| T9 | — | — | envio do id; reset por grupo; `DELETE` só no descarte | — |
| T10 | — | — | navegação sem evento SSE | — |
| T11 | migration idempotente | drop aplicado | — | — |
| T12 | — | entrevista sem a coluna | — | — |
| T13 | — | — | — | id único Q1–Q5 |

---

## Execution Plan

### Phase 0 — Fundação
`T1 [P]` → `T2`
Config e store. Nada visível ainda; tudo testável sem Redis real.

### Phase 1 — Cunhagem
`T3`
O endpoint passa a existir. Ninguém o chama ainda — deploy seguro isolado.

### Phase 2 — Adoção no backend (compatível com front antigo)
`T4 [P]` → `T5` → `T14` → `T6`
Backend aceita `pesquisa_id` opcional com fallback. Front antigo continua funcionando: o
`setup_id` que ele manda passa a ser campo desconhecido e é ignorado pelo Pydantic. **Aqui o
vínculo antigo para de ser gravado** — a coluna continua existindo, mas fica `NULL` para pesquisas
novas. Janela conhecida e aceita: dura até o front subir.

### Phase 3 — Frontend
`T7` → `T8`, `T9` → `T10 [P]`
Fim da janela: a partir daqui as pesquisas novas têm id único.

### Phase 4 — Remoção da ponte *(gated em deploy)*
`T11` → `T12`
**Só depois de T9 estar em produção.** T11 começa com a exportação obrigatória (RN-011).

### Phase 5 — Fechamento
`T13`

---

## Tasks

### T1 [P] — TTL do setup na config
- **RN**: RN-002
- **What**: `pesquisa_setup_ttl_seconds: int = 604800` em `Settings` (7 dias — rede de segurança,
  não prazo de uso; ver D-05).
- **Where**: `src/personas_sinteticas_quali/config.py` (junto do bloco `--- SSE ---`, que já
  concentra os TTLs de ticket)
- **Depends on**: —
- **Reuses**: padrão de `sse_ticket_ttl_seconds` / `gerar_direto_ticket_ttl_seconds`
- **Done when**: `get_settings().pesquisa_setup_ttl_seconds == 604800` sem env var.
- **Tests**: unit — default; override por env var.
- **Gate**: `.venv/Scripts/pytest -q` verde.

### T2 — Store Redis da sessão de setup
- **RN**: RN-002, RN-010, RN-020, RN-022
- **What**: `PesquisaSetupStore` com quatro operações:
  - `registrar(pesquisa_id, tenant_id)` — `SET pesquisa_setup:{id} {tenant_id} EX {ttl}`;
  - `adotar(pesquisa_id, tenant_id) -> bool` — CAS atômico (script Lua): troca o valor por
    `adotado:{tenant_id}` e renova o TTL **só** se o valor corrente for exatamente `tenant_id`;
    `False` em qualquer outro caso (inexistente, outro tenant, já `adotado:*`);
  - `encerrar(pesquisa_id)` — `DEL` incondicional, o fim de vida normal (RN-020);
  - `descartar(pesquisa_id, tenant_id) -> bool` — `DEL` condicionado ao valor `== tenant_id`
    (Lua), para o setup abandonado (RN-022); no-op em chave já adotada.
  Nenhuma delas levanta: erro de Redis é logado e vira `False`/`None`/no-op.
- **Where**: `adapters/messaging/pesquisa_setup_store.py` (novo)
- **Depends on**: T1
- **Reuses**: `adapters/messaging/redis_provider.py:16` (`get_redis_async_client`, singleton
  `lru_cache`); convenção de chave e `_decode` de `redis_job_store.py:13-25`
- **Done when**: `adotar` devolve `True` na 1ª chamada e `False` na 2ª (uso único, chave **viva**
  e marcada); `descartar` não apaga chave já adotada; `encerrar` apaga sempre.
- **Tests**: unit com dublê de cliente Redis — registrar grava com TTL; `adotar` marca, renova TTL
  e não apaga; 2ª adoção → `False`; adoção com tenant divergente → `False`; `descartar` apaga só a
  não adotada; `encerrar` apaga; cliente que levanta → `False`/no-op sem propagar.
- **Gate**: `.venv/Scripts/pytest -q` verde, sem Redis rodando.

### T3 — `POST` e `DELETE` de `/personas/pesquisas/setup`
- **RN**: RN-001, RN-003, RN-022
- **What**:
  1. `POST` que cunha `str(uuid4())`, registra via T2 e devolve `{"pesquisa_id": ...}`. Falha no
     registro → `200` + `logger.warning("pesquisa_setup_registro_falhou")`.
  2. `DELETE /personas/pesquisas/setup/{pesquisa_id}` que chama `descartar()` — apaga só a chave
     do próprio tenant ainda não adotada. Qualquer outro caso é no-op com `204`, nunca erro.
- **Where**: `adapters/http/routes/pesquisas.py` (novo), registrado em `main.py`
- **Depends on**: T2
- **Reuses**: `Depends(get_current_user_id)` + `Depends(get_resolved_tenant_id)` de
  `adapters/http/auth.py`, idênticos aos usados em `questionarios.py:43-44`
- **Done when**: `POST` autenticado devolve UUID válido e a chave existe no store; `DELETE` do
  próprio tenant remove a chave; `DELETE` de chave adotada ou de outro tenant deixa a chave viva.
- **Tests**: unit — `POST` 200 + formato UUID; sem token → 401; store que levanta → ainda 200.
  `DELETE`: apaga a não adotada; no-op em adotada; no-op em outro tenant; store levantando → 204.
- **Gate**: `.venv/Scripts/pytest -q` verde.

### T4 [P] — `/questionarios/gerar` passa a receber `pesquisa_id`
- **RN**: RN-004, RN-005, RN-006
- **What**: `GerarQuestionarioPayload.setup_id` → `pesquisa_id`. `_correlation_id()` inalterado na
  lógica (valida UUID, cai em `uuid4()`), só muda o nome do argumento. **Não** consultar o Redis.
- **Where**: `adapters/http/schemas.py:162`, `adapters/http/routes/questionarios.py:25-35,47`
- **Depends on**: — (independente de T1–T3)
- **Reuses**: `_correlation_id()` como está
- **Done when**: 3 chamadas com o mesmo `pesquisa_id` compartilham `correlation_id`; ausente ou
  malformado gera roteiro normalmente.
- **Tests**: adaptar `tests/unit/test_cobertura_usage_quali.py:192-215` (renomear o campo);
  manter a asserção de que malformado não levanta.
- **Gate**: `.venv/Scripts/pytest -q` verde.

### T5 — Adoção validada do `pesquisa_id` nas rotas de entrevista v2
- **RN**: RN-007, RN-008, RN-009, RN-010
- **What**: `IniciarEntrevistaV2Body.setup_id` → `pesquisa_id`. Nas duas rotas, um helper decide o
  id da entrevista: adota o do body se (1) UUID válido, (2) `adotar()` devolve `True` para o
  `tenant_id` da requisição, (3) não existe entrevista com esse id. Qualquer falha → `str(uuid4())` +
  `logger.warning("pesquisa_id_rejeitado", motivo=...)`. O helper roda na borda HTTP, antes de
  `sse_response`.
- **Where**: `adapters/http/schemas.py:146`, `adapters/http/routes/entrevistas.py:82-125`
- **Depends on**: T2
- **Reuses**: `EntrevistaRepo.obter` para a condição (3); `stream_com_escopo_de_uso` inalterado —
  só recebe outro `correlation_id`
- **Done when**: id registrado é adotado como `entrevista_id` **e** `correlation_id`, e a chave
  fica **viva** com valor `adotado:{tenant_id}`; cada motivo de rejeição cai no fallback sem erro
  HTTP.
- **Tests**: unit, um caso por condição — adotado (chave viva e marcada); não registrado; tenant
  divergente; id já existente; segunda adoção do mesmo id; Redis levantando. Nenhum devolve
  4xx/5xx.
- **Gate**: `.venv/Scripts/pytest -q` verde.

### T14 — Encerrar a chave no fim da pesquisa
- **RN**: RN-020, RN-021
- **What**: envolver em `try/finally` os streams que fecham a pesquisa e chamar `encerrar(id)` no
  `finally`: `/entrevistas/v2/gerar` (geração → síntese → síntese geral → resultado) e
  `/entrevistas/{id}/sintetizar`. `/entrevistas/v2/iniciar` **não** encerra — ali a pesquisa ainda
  não acabou. Erro do store vira `logger.warning("pesquisa_setup_encerramento_falhou")`, nunca
  evento de erro no stream.
- **Where**: `adapters/http/routes/entrevistas.py:103-126` (`/v2/gerar`) e `:155-170`
  (`sintetizar`); helper de wrapping junto de `adapters/http/sse.py` ou do próprio módulo de rotas
- **Depends on**: T5
- **Reuses**: `sse_response` e `stream_com_escopo_de_uso` inalterados — o wrapper entra **por
  fora**, para que o `finally` também rode quando o cliente desconecta e o gerador é fechado
- **Done when**: ao fim de um stream completo a chave não existe mais; num stream que levanta no
  meio, idem.
- **Tests**: unit com dublê do store e stream falso — fim normal chama `encerrar` uma vez; stream
  que levanta chama igual; `GeneratorExit` (desconexão) chama igual; store que levanta não
  quebra o stream nem emite evento de erro.
- **Gate**: `.venv/Scripts/pytest -q` verde.
- **Nota**: numerada 14 por ser acréscimo posterior (D-05); **executa na Phase 2, entre T5 e T6**.

### T6 — Services perdem o parâmetro `setup_id` + teste de id único
- **RN**: RN-019 (parte 1)
- **What**: remover `setup_id` da assinatura dos services e o `setup_correlation_id=` da criação da
  entrevista. Acrescentar o teste de regressão que roda o fluxo quali completo e assevera **um
  único** `correlation_id` cobrindo as cinco operações.
- **Where**: `application/entrevista_service.py:616,626,708,716`,
  `application/sintese_service.py:344,350`, `tests/unit/` (teste novo)
- **Depends on**: T5
- **Reuses**: `tests/fakes.py::SpyUsageLLMClient` + `assert_cobertura`, já usados em
  `test_cobertura_usage_quali.py`
- **Done when**: `set(spy.correlation_ids)` tem tamanho 1 num fluxo que cobre Q1–Q5.
- **Tests**: o próprio teste é a entrega. Assevera as 5 operações e um id só.
- **Gate**: `.venv/Scripts/pytest -q` verde. **Neste ponto o backend está completo e deployável.**

### T7 — Front: cliente do endpoint + `setup-session` por grupo
- **RN**: RN-015, RN-016 (parte)
- **What**: `pesquisas-api.ts` chamando `POST /personas/pesquisas/setup`. `setup-session.ts` troca
  `let setupId: string | null` por `Map<string, string>`: `getPesquisaId(grupoId)` async e
  memoizada por grupo, `resetPesquisaId(grupoId)` e `resetTodos()`.
- **Where**: `apps/web/src/features/quali-research/services/pesquisas-api.ts` (novo),
  `.../services/setup-session.ts`
- **Depends on**: T3
- **Reuses**: cliente HTTP de `questionario-api.ts`; o comentário de estado-de-módulo já em
  `setup-session.ts:12-15` explica a escolha e continua valendo
- **Done when**: duas chamadas para o mesmo grupo devolvem o mesmo id com **uma** requisição;
  grupos diferentes devolvem ids diferentes.
- **Tests**: web unit — memoização por grupo; reset por grupo não afeta os outros; `resetTodos`
  limpa tudo.
- **Gate**: `npx vitest run` verde.

### T8 — Front: `use-criar-questionario` resolve o id por grupo
- **RN**: RN-017
- **What**: mover a resolução do id para **dentro** do `objectives.map`, enviando `pesquisa_id` do
  grupo em cada `/questionarios/gerar`.
- **Where**: `apps/web/src/features/quali-research/hooks/use-criar-questionario.ts:38,47`,
  `.../services/questionario-api.ts:9`
- **Depends on**: T7
- **Reuses**: o `Promise.all(objectives.map(...))` existente
- **Done when**: setup com 3 grupos dispara 3 `pesquisa_id` distintos.
- **Tests**: web unit — adaptar `use-criar-questionario.test.ts:58,64`: o campo vira `pesquisa_id`
  e a asserção "primeiro === segundo" passa a valer **por grupo**, e a divergência **entre** grupos
  passa a ser asseverada.
- **Gate**: `npx vitest run` verde.

### T9 — Front: início da pesquisa envia o id e reseta só o grupo
- **RN**: RN-016, RN-017, RN-023
- **What**: `use-iniciar-pesquisa` envia o id de `args.scope`; o `finally` chama
  `resetPesquisaId(args.scope)` em vez do reset global — **sem** chamar o `DELETE`, porque aquele
  id já foi adotado e quem o encerra é o backend (RN-020). `ReviewContext` passa a chamar
  `resetTodos()`, disparando antes o `DELETE` de cada id ainda no mapa (best-effort, falha
  ignorada) — esses são os setups abandonados.
- **Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts:77,118`,
  `.../features/research/services/entrevistas-gerar-sse.ts:12,77,87-88`,
  `apps/web/src/providers/ReviewContext.tsx:203`
- **Depends on**: T7
- **Reuses**: estrutura do `finally` e o comentário que o justifica (`use-iniciar-pesquisa.ts:115-117`),
  que precisa ser reescrito — hoje ele afirma que a sessão foi consumida por inteiro
- **Done when**: iniciar a pesquisa do grupo A preserva os ids de B e C e **não** dispara
  `DELETE`; descartar a review limpa todos e dispara um `DELETE` por id restante.
- **Tests**: web unit — adaptar `entrevistas-gerar-sse.test.ts:153-178` para `pesquisa_id`;
  novo teste do reset seletivo; teste de que o reset por grupo não chama `DELETE`; teste do
  descarte chamando `DELETE` por id e ignorando falha.
- **Gate**: `npx vitest run` verde. **Front deployável. Fim da janela sem vínculo.**

### T10 [P] — Front: navegação sem depender do evento `iniciada` *(P2)*
- **RN**: RN-018
- **What**: remover `capturedEntrevistaId` e navegar com o id já conhecido.
- **Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts:70,86-88,110`
- **Depends on**: T9
- **Reuses**: —
- **Done when**: navegação correta mesmo se o evento `iniciada` não chegar.
- **Tests**: web unit — stream sem `iniciada` ainda navega para o id certo.
- **Gate**: `npx vitest run` verde.
- **Nota**: puramente cosmético. Se o prazo apertar, adiar sem prejuízo funcional.

### T11 — Exportar os pares e remover a coluna
- **RN**: RN-011, RN-012, RN-014
- **What**:
  1. **Antes de tudo**: exportar `id` + `setup_correlation_id` de `personas.entrevistas` onde a
     coluna não é nula, por ambiente. Guardar o artefato fora do repo. É a única cópia do vínculo
     depois deste passo.
  2. Revision `p6i7d8e9f0a1` (revises `o5h6c7d8e9f0`) com drop idempotente e downgrade que recria a
     coluna nullable, documentando no docstring que os **dados não voltam**.
- **Where**: `alembic/versions/p6i7d8e9f0a1_drop_setup_correlation_id_from_entrevistas.py` (novo)
- **Depends on**: T9 **em produção** — não é dependência de código, é de deploy (RN-014)
- **Reuses**: o padrão idempotente de `o5h6c7d8e9f0_add_setup_correlation_id_to_entrevistas.py:36-56`
  (inspector checando a coluna antes de agir)
- **Done when**: `migrate current` mostra `p6i7d8e9f0a1 (head)` e a coluna não existe.
- **Tests**: unit — `upgrade` roda duas vezes sem erro; integration `-m pg` — coluna ausente.
- **Gate**: `PERSONAS_QUALI_TEST_DB=... .venv/Scripts/pytest -m pg -q` verde.
- **Checklist de execução**: [ ] exportado em dev · [ ] exportado em homolog · [ ] exportado em prod
  · [ ] T9 confirmado em produção · [ ] migration aplicada

### T12 — Modelo, entidade e mappers sem o campo
- **RN**: RN-013, RN-019 (parte 2)
- **What**: remover `setup_correlation_id` do ORM, da entidade e dos dois lados do mapper. Apagar
  `tests/unit/test_setup_correlation_id.py` — ele testa um campo que deixou de existir, e a
  regressão que importa já está coberta por T6.
- **Where**: `adapters/persistence/models.py:114`, `domain/entities.py:87`,
  `adapters/persistence/mappers.py:131,149`, `tests/unit/test_setup_correlation_id.py` (removido)
- **Depends on**: T11
- **Reuses**: —
- **Done when**: `grep -rn setup_correlation_id src/ tests/` não devolve nada.
- **Tests**: integration `-m pg` — criar e listar entrevista continua funcionando.
- **Gate**: suíte completa verde.

### T13 — Fechamento: smoke e verificação
- **RN**: todas
- **What**: atualizar `scripts/smoke_quali_token_usage.py` — em vez de conferir
  `setup_correlation_id_persistido`, conferir que Q1–Q5 caem num `correlation_id` só. Remeasure do
  gate e atualização de `.specs/codebase/TESTING.md` se a contagem mudar.
- **Where**: `scripts/smoke_quali_token_usage.py:79-83,171`
- **Depends on**: T12
- **Reuses**: estrutura do smoke atual
- **Done when**: smoke passa contra Postgres local com api-app de pé, mostrando um id único.
- **Tests**: o próprio smoke.
- **Gate**: `.venv/Scripts/pytest -q` + smoke verde.

---

## Rastreabilidade requisito → task

| Requisito | Task |
| --- | --- |
| RN-001, RN-003 | T3 |
| RN-002 | T1, T2 |
| RN-004, RN-005, RN-006 | T4 |
| RN-007, RN-008 | T5 |
| RN-009 | T3, T5 |
| RN-010 | T2, T5 |
| RN-020, RN-021 | T2, T14 |
| RN-022 | T2, T3 |
| RN-023 | T9 |
| RN-011, RN-012, RN-014 | T11 |
| RN-013 | T12 |
| RN-015 | T7 |
| RN-016 | T7, T9 |
| RN-017 | T8, T9 |
| RN-018 | T10 |
| RN-019 | T6 (teste novo), T12 (remoção do antigo) |

---

## Riscos de execução

| Risco | Como evitar |
| --- | --- |
| Rodar T11 antes de T9 estar em produção | Checklist explícito na T11; RN-014 |
| Esquecer a exportação da RN-011 | Primeiro item do checklist da T11, antes de escrever a migration |
| Testes novos passando a exigir Redis | Desenho embutido #5: dublê do store em toda unit |
| "Consertar" a assimetria da RN-006 durante o code review | Desenho embutido #2 + rationale na spec |
| Reset global sobrevivendo no front | T9 tem teste dedicado ao reset seletivo |
| `GET` + `SET` em vez do CAS atômico na adoção | Desenho embutido #3; teste de segunda adoção na T5 |
| Adoção apagando a chave (hábito do desenho antigo) — o `DEL` da T14 vira no-op silencioso | T5 assevera **chave viva e marcada** depois da adoção |
| Chamar o `DELETE` no reset por grupo, matando a chave de uma pesquisa em curso | RN-023; teste dedicado na T9 |
| Encerramento fora do `finally` — não roda em erro nem em desconexão | T14 testa os três caminhos (fim normal, exceção, `GeneratorExit`) |
| Deixar T6 sem o teste de id único | O teste **é** a entrega da task, não um extra |
