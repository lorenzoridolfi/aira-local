# Design — relatório de uso da LLM (api-personas)

Spec: `spec.md` (PRL-01..24). Raiz: `apps/api-personas-sinteticas-quali` (pacote
`personas_sinteticas_quali`, abaixo `pkg/`). Espelho do squad:
`apps/api-ai-squad/app/modules/orchestration/{infrastructure/llm/call_logging.py,
application/reports/llm_usage_report.py, infrastructure/persistence/llm_usage_report.py}`,
`apps/api-ai-squad/scripts/llm_usage_report.py`. O código é de outra app (outro pacote); o
padrão é copiado e adaptado, não importado.

```mermaid
flowchart LR
  R[rotas / stream por ticket] -->|generation_usage_scope + llm_call_scope| S[services de geração]
  S -->|llm_call_detail persona i/n| C[OpenAILLMClient / LiteLLMHttpClient]
  C -->|_registrar_chamada, agendado| L[LlmCallRecorder singleton]
  L -->|fail-open, sessão própria| T[(personas.llm_call)]
  T --> X[LlmUsageReportReader] --> M[render_report]
  M --> Sc[scripts/llm_usage_report.py stdout]
  M -->|for_client| H[GET /personas/grupos/:id/llm-report] --> F[⋮ PersonaCard]
```

## D-1 Contexto da chamada (separado do ledger)

Em `pkg/application/llm_usage_context.py` (já é o lar da taxonomia), sem mexer em
`GenerationUsageContext` (alimenta o ledger do api-app):

```python
@dataclass(frozen=True)
class LlmCallScope:
    user_name: str | None = None
    grupo_id: str | None = None
    persona_id: str | None = None
    detail: str | None = None

llm_call_scope_var: ContextVar[LlmCallScope | None]
@contextmanager
def llm_call_scope(*, user_name=None, grupo_id=None) -> Iterator[None]      # rota/serviço
@contextmanager
def llm_call_persona(persona_id: str, detail: str) -> Iterator[None]       # worker; replace()
def current_llm_call_scope() -> LlmCallScope | None
DESCRICAO_OPERACAO: dict[str, str]   # se já existir (main), reusar o nome; senão criar
def purpose_for(operation: str | None, detail: str | None) -> str
```

⚠️ O mesmo cuidado de `stream_com_escopo_de_uso`: `sse.py` roda cada `__anext__` numa task
nova; o escopo da chamada tem de ser reaberto dentro do laço. Solução: `stream_com_escopo_de_uso`
ganha `user_name: str | None = None, grupo_id: str | None = None` e reabre os dois escopos
juntos. Os workers de persona são `create_task` disparados de dentro do escopo → herdam a cópia.

Catálogo (todas de `OPERACOES_CONHECIDAS`; teste de cobertura):

| operation | descrição |
| --- | --- |
| persona_attributes | Sugerir atributos do grupo de personas |
| persona_profiles | Gerar os perfis das personas do grupo |
| persona_narrative | Escrever a narrativa da persona |
| persona_personality_axioms | Definir axiomas de personalidade da persona |
| persona_knowledge_ignorance | Mapear o que a persona sabe e ignora |
| persona_anchors_media | Definir âncoras e mídias da persona |
| persona_summary | Resumir a persona |
| quali_questionnaire | Gerar o questionário da pesquisa |
| quali_interview_persona | Resposta da persona na entrevista |
| quali_synthesis_block | Sintetizar um bloco da entrevista |
| quali_synthesis_question | Sintetizar uma pergunta da entrevista |
| quali_synthesis_overall | Síntese geral da entrevista |

## D-2 Tabela `personas.llm_call` (alembic `y5r6s7t8u9v0_create_llm_call`, down = `x4q5r6s7t8u9`)

| coluna | tipo | nota |
| --- | --- | --- |
| id | uuid PK | `uuid4` da app |
| tenant_id | text NOT NULL | `'unscoped'` sem contexto (PRL-04) |
| correlation_id | text NOT NULL | `''` sem contexto |
| operation | text NOT NULL | `'unknown'` sem operação |
| purpose | text NOT NULL | PRL-07 |
| model | text NULL | |
| input | jsonb NOT NULL | mensagens `[{role, content}]` |
| prompt | text NOT NULL | `render_prompt(messages)` (`### <role>` + conteúdo, sem alteração) |
| request_meta | jsonb NOT NULL default `{}` | `{"mode": "chat"|"json"|"structured_chat"|"structured_responses", "response_format": <nome do schema>}` |
| output | jsonb NULL | `{"text": ...}` ou `{"json": ...}` |
| status | text NOT NULL CHECK ('ok','error') | |
| error | text NULL | `Classe: msg` ≤ 500 |
| input_tokens, output_tokens, latency_ms | int NULL | |
| user_id, user_name, grupo_id, persona_id | text NULL | sem FK (log sobrevive a deletes) |
| created_at | timestamptz NOT NULL default now() | |

Índices: `(grupo_id, created_at)`, `(persona_id)`, `(tenant_id, user_id, operation, created_at)`.
Model `LlmCall` em `adapters/persistence/models.py`. Sem FK cross-schema.

## D-3 Gravação

- Port `LlmCallLog` (`pkg/ports/llm.py`): `async def record(entry: LlmCallEntry) -> None`;
  `LlmCallEntry` dataclass com as colunas; `render_prompt(messages) -> str` puro no mesmo port.
- Adapter `SqlLlmCallLog` (`adapters/persistence/llm_call_log.py`): INSERT com
  `get_sessionmaker()()` próprio, uma transação por linha; `sem_nul` no `input`/`output`/`prompt`.
- `LlmCallRecorder` (`adapters/llm/call_log.py` — se o arquivo da `main` não existe na develop,
  criar; nome do logger `personas_sinteticas_quali.llm_call`): `schedule(entry)` faz
  `asyncio.create_task` guardando a referência num `set`; `_safe_record` captura toda exceção →
  `logger.warning("llm_call_log_failed error_type=%s")`; `async drain()`. Singleton por
  `functools.lru_cache` em `dependencies.py` (`get_llm_call_recorder`), drenado no `lifespan`.
- `OpenAILLMClient.__init__(..., call_recorder: LlmCallRecorder | None = None)`. Um helper
  `_registrar(messages, mode, response_format, started, response=None, output=None, exc=None)`
  é chamado nos três pontos de rede (`chat` → `_create_completion`; `_structured_via_chat`;
  `_structured_via_responses`), lendo `get_llm_call_context()` (tenant/user/correlation/op) e
  `current_llm_call_scope()`. Tokens: mesma extração do `_publish_usage` (fatorar em função
  pura `_extrair_tokens(raw_usage)`, sem mudar o comportamento do ledger).
  `LiteLLMHttpClient` herda — só sobrescreve `_create_completion`/`_parse_completion`.
  `get_llm_client` recebe `call_recorder` e repassa nos 3 provedores; `get_llm` injeta o singleton.
- `strict_usage` não se aplica à gravação (gravar sem contexto é permitido, PRL-04).

## D-4 Pontos de escopo (PRL-08..10)

| Ponto | escopo |
| --- | --- |
| `routes/personas.py` gerar-atributos, gerar-preview | `llm_call_scope(user_name=x-user-name)` (sem grupo) |
| `routes/personas.py` gerar, gerar-direto, confirmar-preview | `stream_com_escopo_de_uso(..., user_name, grupo_id=payload.grupo_id)` |
| `gerar-direto/ticket` | `emitir` grava `user_name` no payload do Redis; `stream_gerar_direto` lê e repassa |
| `persona_generation._worker_persona` | `p_id` gerado no início; `with llm_call_persona(p_id, f"persona {i+1}/{total} · {nome}")` em volta das 5 chamadas; o mesmo `p_id` é salvo |
| entrevistas/questionários | `user_name` onde o header está à mão; sem grupo (fora do relatório, mas gravado) |

`user_name` vem de um dependency novo `get_current_user_name(request) -> str | None`
(`x-user-name` não vazio) em `adapters/http/auth.py`.

## D-5 Relatório

- `pkg/application/llm_usage_report.py` (puro): `ReportGrupo(grupo_id, tenant_id, label,
  description, tipo, criado_em)`, `ReportCall` (colunas), `render_report(grupo, attributes,
  calls, generated_at, *, persona_names: Mapping[str,str], for_client=False) -> str`. Copiar do
  squad `fence_for`, `fenced`, `fmt_*`, `cell`, `error_class`, `_Totals`; etapas:
  `1. Briefing do grupo` (sem LLM), `2. Atributos sugeridos`, `3. Criação do grupo` (sem LLM),
  `4. Perfis`, `5. Construção das personas`. Seção extra "Por persona" (nome, chamadas, tokens,
  erros). Título: `# Relatório de uso da LLM — grupo «<label>»`.
- `adapters/persistence/llm_usage_report.py`: `SqlLlmUsageReportReader(sessionmaker)`:
  `grupo(grupo_id, tenant_id | None)`, `calls(grupo_id)` = `operation LIKE 'persona\_%'` e
  (`grupo_id = :g` ou `persona_id IN (SELECT id FROM personas.personas WHERE grupo_id = :g)`),
  `attributes(tenant, user, before)` (PRL-12), `persona_names(grupo_id)`.
- `application/llm_usage_report_service.py`: `LlmUsageReportService.gerar(grupo_id, tenant_id,
  *, for_client) -> RelatorioLlm(filename, markdown)`; levanta `GrupoNaoEncontrado` /
  `RelatorioIndisponivel` (erros de domínio existentes ou novos em `domain/errors.py`).
- Script `scripts/llm_usage_report.py` (`python -m scripts.llm_usage_report --grupo <id>`):
  engine por `DATABASE_URL` (via `build_engine()` que já lê settings) — imprime no stdout.

## D-6 Rota

`GET /personas/grupos/{grupo_id}/llm-report` no router de grupos (`routes/grupos.py`), com
`get_resolved_tenant_id` e um guard `require_mjv_admin(request)` (403) em `auth.py`
(papel em `x-app-roles`, `MJV_ADMIN_ROLE`). Resposta `Response(markdown, media_type=MARKDOWN,
headers={"Content-Disposition": ...})`. Erros → 404 com os textos da spec.

## D-7 Front (`apps/web`, skill aira-front)

- `features/synthetic-users/services/personas-api.ts`: `exportarRelatorioLlm(token, grupoId,
  customerId?)` → `{filename, conteudo}` (lê `Content-Disposition`, fallback
  `relatorio-llm-<id>.md`); 404 → erro com o `detail`.
- `PersonaCard.tsx`: prop opcional `onExportLlmReport?: (cluster) => void` → item "Exportar
  relatório de LLM" (ícone de download) no ⋮; `showDropdown` passa a considerá-lo.
- `HomePersonasView.tsx`: passa o handler só quando o papel é mjv-admin (helper de
  `app-role.ts`), com trava de reentrância, `baixarTexto` de `components/shared/arquivos/baixar.ts`,
  toasts no padrão da tela.
- Referência de UX: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx` e
  `squad-engine.ts` (`llm-report`).

## Testes

| Alvo | Tipo |
| --- | --- |
| `llm_usage_context` (escopo, persona, purpose, catálogo cobre OPERACOES_CONHECIDAS, reabertura no stream) | unit |
| `OpenAILLMClient` grava ok/erro/sem contexto/fallback; falha do recorder não derruba | unit (fakes do SDK já usados em `test_llm_client.py`) |
| `LlmCallRecorder` agenda, drena, fail-open | unit |
| `render_report` (cliente × operador, cercas, etapas, por persona) | unit golden-ish |
| service do relatório (404s) + rota (403/404/200 + headers) | unit com fakes |
| worker grava `persona_id` igual ao salvo | unit (`test_persona_generation.py`) |
| migration + `SqlLlmCallLog` + reader | integration (se o padrão de `tests/integration` permitir; senão registrar) |
| front: `PersonaCard.test.tsx`, teste do serviço | vitest (só esses arquivos) |
