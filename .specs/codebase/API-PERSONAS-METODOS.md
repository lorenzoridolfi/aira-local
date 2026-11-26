# api-personas-sinteticas-quali — Mapa de métodos e fluxos de chamada

> **Escopo:** todos os arquivos Python de `apps/api-personas-sinteticas-quali` (`src/personas_sinteticas_quali/**` e `scripts/**`; testes e migrations Alembic fora) — 79 arquivos, ~17 mil linhas, 680 definições `def`/`async def` (511 nomes únicos).
> **Commit de referência:** `e73c36ef` (develop, 01/10/2026). Números de linha valem para esse commit.
> **Convenção:** `pkg/` = `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali`.
> **Método:** leitura do código de cada função; chamadores levantados por `grep` no pacote (testes ignorados). Nenhuma suíte foi executada. Os 28 diagramas mermaid foram validados com o parser do `mermaid`.

## Como ler

| Parte | Conteúdo | Pergunta que responde |
|---|---|---|
| [1 — Rotas](#parte-1) | Catálogo de endpoints + cadeia de chamadas de cada handler até a borda de I/O + diagramas de sequência por router | *Como cada método é chamado a partir das rotas?* |
| [2 — Entrevistas, síntese, questionários](#parte-2) | `entrevista_service`, `sintese_service`, `roteiro`, `questionario_*`, `settings/preview/job_ticket` | O que cada serviço faz |
| [3 — Geração de personas](#parte-3) | `gerador_personas`, `schemas_v3`, `progress`, `persona_generation`, `camada_psicografica`… | Como uma persona é gerada |
| [4 — Grupos, orquestração, domínio e ports](#parte-4) | `grupo_service`, `orquestracao_*`, `llm_usage_context`, `domain/*`, `ports/*` | Regras de domínio, contratos e fluxo assíncrono |
| [5 — Persistência](#parte-5) | Repositórios SQLAlchemy, modelos, mappers, UoW, resolução de tenant | Que SQL cada método executa |
| [6 — Boot e infraestrutura](#parte-6) | `main`, `config`, `dependencies`, auth, SSE, LLM, Redis, SQS, PDF, usage, scripts | Como a app sobe e fala com o mundo |

Em cada parte, cada arquivo tem uma tabela **Método · Linha · O que faz · Efeitos colaterais/I/O · Chamado por**.

## Visão geral da arquitetura

```mermaid
flowchart LR
    Web["apps/web"] --> GW["api-gateway: valida JWT e injeta x-user-sub, x-tenant-id, x-app-roles, x-customer-id"]
    GW -->|"/api/personas/* reescrito para /personas/*"| R["Routers FastAPI (adapters/http/routes)"]
    R --> D["dependencies.py + auth.py (Depends)"]
    D --> S["Serviços de aplicação (application/*)"]
    S --> G["Geração: gerador_personas + camada_psicografica"]
    S --> P["Ports (ports/*)"]
    G --> P
    P --> UOW["SQLAlchemyUnitOfWork + repositórios"]
    P --> LLM["OpenAILLMClient"]
    P --> MSG["Redis (job store, tickets, setup) e SQS"]
    UOW --> PG[("PostgreSQL schema personas")]
    LLM --> AZ["Azure OpenAI"]
    LLM --> USG["api-app POST /internal/llm-usage"]
    MSG --> LAMBDA["Lambda de orquestração"]
    LAMBDA -->|"POST /personas/interno/... x-internal-token"| R
```

```mermaid
sequenceDiagram
    autonumber
    participant C as Cliente
    participant GW as Gateway
    participant RT as Router
    participant DEP as Depends
    participant SVC as Servico
    participant UOW as UnitOfWork
    participant DB as Postgres
    participant LLM as LLM
    C->>GW: HTTP com JWT
    GW->>RT: /personas/... com headers de identidade
    RT->>DEP: get_current_user / get_resolved_tenant_id / get_uow / get_llm
    DEP-->>RT: CurrentUser, tenant, uow, llm
    RT->>SVC: metodo do servico
    SVC->>UOW: async with uow
    UOW->>DB: SELECT / INSERT / UPDATE
    opt operacao com IA
        SVC->>LLM: chat ou structured
        LLM-->>SVC: resposta + uso publicado no api-app
    end
    alt erro de dominio
        SVC-->>RT: DomainError
        RT-->>C: error_handlers mapeia para 4xx/5xx
    else sucesso
        SVC-->>RT: resultado
        RT-->>C: JSON, SSE ou PDF
    end
```

## Achados consolidados

Pontos que apareceram na leitura e merecem triagem. O detalhe está na parte indicada.

**Segurança / isolamento de tenant**
1. `GET /personas/grupos/{grupo_id}/personas` não tem nenhuma dependência de identidade, e `por_grupo` filtra só por `grupo_id`: quem tem o id lê personas de outro tenant (Partes 1 e 4).
2. `GET /personas/orquestracao/{job_id}/status` não confere se o job pertence ao usuário (Parte 1).
3. A autorização das entrevistas é mista: `resultados`, GET, PUT, DELETE e listagem são por tenant; progresso, resultados por persona, PDF e síntese são por dono (Partes 1 e 2).
4. A orquestração não envia `tenant_id` no payload SQS. A persistência usa o tenant do dono, então um usuário MJV num cliente grava no tenant errado (Partes 1 e 4).
5. `grupo_to_orm` ainda tem fallback para `DEV_TENANT_ID`; `entrevistas.tenant_id` é nullable; `grupos.deletar` desassocia personas sem filtrar por tenant (Parte 5).
6. O 503 de `auth.py` é inalcançável: `SQLAlchemyUserDirectory` engole `Exception`, então uma falha de banco vira 403 ou cai no tenant próprio (Parte 5).

**Comportamento**
7. `persona_generation.py:121/387` força `llm.model = 'gpt-5.4'` e ignora `LLM_MODEL` (Partes 1 e 3).
8. `OpenAILLMClient` ignora `temperature`, `max_tokens` e `top_p` da instância e usa as constantes do módulo (Parte 6).
9. Cinco streams SSE (gerar, confirmar-preview, entrevistas v2 iniciar/gerar, sintetizar) não usam heartbeat nem detecção de desconexão (Parte 1).
10. Erros chegam no formato errado: `confirmar-preview` sem preview devolve 200 com evento de erro; as chaves dos eventos divergem (`type/detail` × `tipo/mensagem`); `PUT /entrevistas/{id}` com roteiro inválido dá 500 (Partes 1 e 3).
11. Quando o LLM falha na síntese, a mensagem de erro é gravada como se fosse a síntese (Parte 2).
12. `error_handlers` mapeia por `type(exc)` exato: uma subclasse não mapeada cai em 400 (Partes 4 e 6).
13. O callback `persistir` só é idempotente pela flag no Redis: um retry após commit pode duplicar personas (Parte 4).

**Código morto / divergências**
14. Toda a cadeia legada `GeradorPersonas.gerar_personas` → `construir_identidade_completa` → `extrair_*` não tem chamador. Também não têm chamador: `enriquecer_persona`, `ler_questionario`/`ler_pesquisa`, vários métodos de repositório (`respostas_paginadas`, `count_*`, `get_citacoes`, `deletar`, `status_personas`…) e `get_settings_dep` (Partes 3, 4 e 5).
15. Os ports estão defasados em relação aos adapters: há métodos usados que não estão declarados, assinaturas divergentes, e `EventBus`/`TicketStore` são implementados em `application/` (Parte 4).
16. `PERGUNTAS_PATH` aponta para um JSON inexistente; há duas escalas OCEAN (1–10 × 0–1) com detecção ambígua em `_nivel_ocean` (Parte 3).


---

<a id="parte-1"></a>

## Parte 1 — Camada HTTP de rotas e cadeias de chamada

> Commit de referência: `e73c36ef` (develop). `pkg/` = `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali`.
> Esta seção responde a "como cada método é chamado a partir das rotas": para cada endpoint, a cadeia Router → `Depends` → serviço de aplicação → repositório/adapter → borda de I/O (Postgres, Redis, SQS, LLM Azure/OpenAI, api-app).

### Montagem (main.py) e convenções comuns

- `create_app()` (`main.py:89`) registra os routers nesta ordem (importa: o Starlette resolve na ordem de registro):
  1. `health.router` na raiz **e** em `/personas` (`main.py:95-96`);
  2. `grupos` → `/personas` (antes de `personas`, cuja rota curinga `/{persona_id}` sombrearia `/grupos`);
  3. `entrevistas` → `/personas`;
  4. `orquestracao` → `/personas/orquestracao`;
  5. `interno` → `/personas/interno`;
  6. `questionarios`, `pesquisas`, `settings` → `/personas`;
  7. `personas_grupos_stream`, `personas_gerar_stream` → `/personas` (SSE **sem** guard de usuário: a credencial é o ticket na query);
  8. `personas` → `/personas` (POR ÚLTIMO).
- O gateway reescreve `/api/personas/*` → `/personas/*` (`PREFIXO_PERSONAS`, `main.py:86`) e injeta os headers de identidade (`x-user-sub`, `x-tenant-id`, `x-app-roles`, `x-customer-id`, `x-user-email`, `x-user-name`).
- Dependências de autenticação (`adapters/http/auth.py`):
  - `get_current_user_id` (`auth.py:61`) — só lê `x-user-sub` (= `public.users.id`); 401 se ausente. **Não toca o banco.**
  - `get_resolved_tenant_id` (`auth.py:136`) → `_resolve_tenant_id` (`auth.py:76`) — não-MJV: `x-tenant-id`; MJV (`mjv-admin`/`mjv-member` em `x-app-roles`): `x-customer-id` (o member é validado por `SQLAlchemyUserDirectory.mjv_atribuido` → `SELECT 1 FROM public.mjv_customer_assignments`, 403 se não atribuído) ou `customer_default_mjv` (mesma tabela), e por fim o próprio `x-tenant-id`. `OperationalError` → 503; sem tenant → 401.
  - `get_current_user` (`auth.py:45`) — monta `CurrentUser(sub, email, name, tenant_id)`; o `tenant_id` vem do mesmo `_resolve_tenant_id`.
  - `verify_internal_token` (`auth.py:144`) — compara `x-internal-token` com `settings.internal_orchestration_token`; 401 se diferente.
- Erros de domínio viram HTTP em `error_handlers.register_error_handlers` (`error_handlers.py:48`): `*NaoEncontrada/o` → 404; `QuantidadeInvalida`/`PayloadVazio` → 400; `RoteiroVazio`/`ProviderNaoConfigurado`/`RegraDominio` → 422; `TicketInvalido` → 401; `TicketDeOutroJob` → 403; `PersonaEmEntrevistaAtiva` → 409 (detail-dict com `personas_bloqueadas`/`entrevistas_ativas`); `FilaNaoConfigurada`/`DependenciaIndisponivel` → 503; `FalhaAoPublicar` → 502; `TenantNaoResolvido` → 500.
- `Depends(get_llm)` (`dependencies.py:43`) cria **um `OpenAILLMClient` novo por requisição** (`adapters/llm/openai_client.py:461`) com `usage_sink=get_usage_client(api_app_internal_url)` (singleton). Se faltar credencial, `ProviderNaoConfigurado` → **422 já na resolução da dependência**, antes do handler. Toda chamada `llm.chat`/`llm.structured` publica o consumo via `_publish_usage` (`openai_client.py:214`) → `ApiAppUsageClient.publish` (`adapters/usage/api_app_usage_client.py:199`) → `POST {api_app}/internal/llm-usage` (fail-open). O contexto de medição é dado por `generation_usage_scope` (rotas não-SSE) ou `stream_com_escopo_de_uso` (rotas SSE) em `application/llm_usage_context.py:64/128`, mais `llm_operation_scope(OP_*)` dentro dos serviços.
- UoW: `get_uow()` (`dependencies.py:39`) → `SQLAlchemyUnitOfWork(get_sessionmaker())` (`adapters/persistence/unit_of_work.py:18`); `async with uow` abre uma `AsyncSession` e expõe `personas/grupos/previews/entrevistas/sinteses/settings` (repositórios em `adapters/persistence/repositories.py`). Saída com exceção → rollback. Todas as tabelas estão no schema `personas` do Postgres (RDS).
- SSE: `sse_response` (`adapters/http/sse.py:101`) envolve o gerador com heartbeat opcional (`: ping`), detecção de desconexão (só quando recebe `request`) e converte exceção do gerador em `data: {"tipo":"erro","mensagem":...}` (o status HTTP já foi 200).

### Catálogo de endpoints

| Método | Path completo | Handler (arquivo:linha) | Auth / Depends | Serviço / método chamado | Resposta |
|---|---|---|---|---|---|
| GET | `/health` e `/personas/health` | `health.py:29` `health` | nenhuma | — | `HealthStatus` 200 (sempre) |
| GET | `/health/ready` e `/personas/health/ready` | `health.py:53` `health_ready` | nenhuma | `_readiness()` → `get_session()` + `SELECT 1` | `ReadinessStatus` 200 / 503 |
| GET | `/health/db` e `/personas/health/db` | `health.py:61` `health_db` | nenhuma | `health_ready()` | idem |
| POST | `/personas/grupos/stream/ticket` | `grupos.py:27` `emitir_ticket_stream_grupos` | `get_current_user`, `get_current_user_id`, `get_grupos_stream_service` | `GruposStreamService.emitir` | `{ticket, expires_in}` 200 |
| GET | `/personas/grupos` | `grupos.py:42` `listar_grupos` | `get_current_user`, `get_grupo_service` | `GrupoService.listar(tenant)` | `list[dict]` 200 |
| POST | `/personas/grupos` | `grupos.py:51` `criar_grupo` | `get_current_user`, `get_current_user_id`, `get_grupo_service` | `GrupoService.criar` | dict 201 |
| PATCH | `/personas/grupos/{grupo_id}` | `grupos.py:75` `atualizar_grupo` | `get_current_user`, `get_current_user_id`, `get_grupo_service` | `GrupoService.atualizar` | dict 200 / 404 |
| GET | `/personas/grupos/{grupo_id}/personas` | `grupos.py:95` `listar_personas_grupo` | **nenhuma dependência de auth** (só `get_grupo_service`) | `GrupoService.listar_personas_grupo` | `list[dict]` 200 |
| DELETE | `/personas/grupos/{grupo_id}` | `grupos.py:103` `deletar_grupo` | `get_current_user`, `get_current_user_id`, `get_grupo_service` | `GrupoService.deletar` | 204 / 404 / 409 |
| POST | `/personas/entrevistas/iniciar` | `entrevistas.py:135` `iniciar_entrevista` | `get_current_user_id`, `get_resolved_tenant_id`, `get_entrevista_service`, `get_llm`; multipart (`arquivo`, `nome`, `persona_ids`) | `EntrevistaService.iniciar_entrevista` (inline, sob `generation_usage_scope`) | dict 200 / 400 / 422 |
| POST | `/personas/entrevistas/v2/iniciar` | `entrevistas.py:157` `iniciar_entrevista_v2` | `get_current_user_id`, `get_resolved_tenant_id`, `get_entrevista_service`, `get_llm`, `get_pesquisa_setup_store` | `EntrevistaService.iniciar_entrevista_v2_stream` | SSE (`iniciada`/`progress`/`done`/`error`) |
| POST | `/personas/entrevistas/v2/gerar` | `entrevistas.py:183` `gerar_entrevista_v2` | idem + `get_sintese_service` | `SinteseService.gerar_entrevista_stream` (geração → síntese → síntese geral → resultado) | SSE |
| GET | `/personas/entrevistas/{id}/progresso` | `entrevistas.py:214` `progresso_entrevista` | `get_current_user_id`, `get_entrevista_service` | `EntrevistaService.progresso_entrevista` | dict 200 / 404 |
| GET | `/personas/entrevistas/{id}/resultados` | `entrevistas.py:223` `resultados_entrevista` | `get_resolved_tenant_id`, `get_entrevista_service` | `EntrevistaService.resultados_entrevista` | dict 200 / 404 |
| GET | `/personas/entrevistas/{id}/resultados-por-persona` | `entrevistas.py:232` `resultados_por_persona` | `get_current_user_id`, `get_entrevista_service` | `EntrevistaService.resultados_por_persona` | dict 200 / 404 |
| POST | `/personas/entrevistas/{id}/sintetizar` | `entrevistas.py:241` `sintetizar_entrevista` | `get_current_user_id`, `get_resolved_tenant_id`, `get_sintese_service`, `get_llm`, `get_pesquisa_setup_store` | `SinteseService.sintetizar_entrevista_stream` | SSE (`progress`/`done`/`error`) |
| GET | `/personas/entrevistas/{id}/pdf` | `entrevistas.py:268` `exportar_pdf` | `get_current_user_id`, `get_entrevista_service` | `EntrevistaService.dados_para_pdf` + `pdf_export.gerar_pdf_async` | `application/pdf` (attachment) / 404 |
| DELETE | `/personas/entrevistas/{id}` | `entrevistas.py:284` `excluir_entrevista` | `get_resolved_tenant_id`, `get_entrevista_service` | `EntrevistaService.excluir_entrevista` (soft delete) | dict 200 / 404 |
| GET | `/personas/entrevistas/{id}` | `entrevistas.py:293` `obter_entrevista` | `get_resolved_tenant_id`, `get_entrevista_service` | `EntrevistaService.obter_entrevista_para_edicao` | dict 200 / 404 |
| PUT | `/personas/entrevistas/{id}` | `entrevistas.py:302` `atualizar_entrevista` | `get_resolved_tenant_id`, `get_entrevista_service`; body `AtualizarEntrevistaPayload` | `EntrevistaService.atualizar_entrevista` | dict 200 / 400 / 404 |
| GET | `/personas/entrevistas` | `entrevistas.py:313` `listar_entrevistas` | `get_resolved_tenant_id`, `get_entrevista_service` | `EntrevistaService.listar_entrevistas` | `list[dict]` 200 |
| POST | `/personas/orquestracao` e `/personas/orquestracao/` | `orquestracao.py:40` `solicitar_orquestracao` | `get_current_user_id`, `get_orquestracao_service`, `get_job_ticket_service` | `OrquestracaoService.solicitar` + `JobTicketService.emitir` | `{job_id, ticket, expires_in}` 202 / 400 / 502 / 503 |
| GET | `/personas/orquestracao/{job_id}/status` | `orquestracao.py:71` `consultar_status_orquestracao` | `get_current_user_id`, `get_orquestracao_service` | `OrquestracaoService.status` | dict 200 / 404 / 502 |
| GET | `/personas/orquestracao/{job_id}/stream?ticket=` | `orquestracao.py:86` `stream_orquestracao` | **ticket** (`JobTicketService.validar`), `get_orquestracao_service`, `get_orquestracao_stream_service` | `OrquestracaoStreamService.stream` | SSE / 401 / 403 / 404 / 502 |
| POST | `/personas/interno/orquestracao/{job_id}/concluido` | `interno.py:25` `concluir_orquestracao` | `verify_internal_token`, `get_orquestracao_service` | `OrquestracaoService.persistir` | 204 / 401 / 502 |
| GET | `/personas/interno/llm-usage/stats` | `interno.py:40` `stats_llm_usage` | `verify_internal_token` | `get_usage_client(...).estatisticas()` | dict 200 / 401 |
| POST | `/personas/questionarios/gerar` | `questionarios.py:78` `gerar_questionario` | `get_current_user_id`, `get_resolved_tenant_id`, `get_questionario_service`, `get_grupo_service_factory`, `get_llm` | `QuestionarioService.gerar` ou `.gerar_por_foco` (+ `GrupoService.dados_para_roteiro`) | `RoteiroGeradoOut` 200 / 502 |
| POST | `/personas/pesquisas/setup` | `pesquisas.py:36` `abrir_pesquisa_setup` | `get_current_user_id`, `get_resolved_tenant_id`, `get_pesquisa_setup_store` | `PesquisaSetupStore.registrar` | `PesquisaSetupResponse` 200 |
| DELETE | `/personas/pesquisas/setup/{pesquisa_id}` | `pesquisas.py:60` `descartar_pesquisa_setup` | idem | `PesquisaSetupStore.descartar` | 204 (sempre) |
| GET | `/personas/settings` | `settings.py:46` `get_settings` | router: `get_current_user`; `get_settings_service` | `SettingsService.get_settings` | dict 200 |
| POST | `/personas/settings` | `settings.py:51` `save_settings` | router: `get_current_user`; `get_settings_service` | `SettingsService.save_settings` | dict 200 / 422 |
| GET | `/personas/settings/providers` | `settings.py:66` `list_providers` | router: `get_current_user` | — (constante) | dict 200 |
| GET | `/personas/settings/providers/{provider_id}/models` | `settings.py:71` `list_provider_models` | router: `get_current_user` | `_fetch_openai_models` (OpenAI REST) ou fallback | dict 200 / 404 |
| GET | `/personas/grupos/stream?ticket=` | `personas_grupos_stream.py:20` `stream_grupos` | **ticket** (`GruposStreamService.validar`) | `GruposStreamService.stream_eventos` | SSE (snapshot JSON da lista) / 401 |
| GET | `/personas/gerar-direto/stream?ticket=` | `personas_gerar_stream.py:29` `stream_gerar_direto` | **ticket** (`GerarDiretoStreamService.validar_e_carregar`), `get_persona_generation_service`, `get_llm` | `PersonaGenerationService.gerar_direto_sse` | SSE / 401 |
| GET | `/personas` e `/personas/` | `personas.py:82` `listar_personas` | `get_current_user_id`, `get_persona_service` | `PersonaService.listar` | `list[dict]` 200 |
| POST | `/personas` e `/personas/` | `personas.py:91` `salvar_persona` | `get_current_user_id`, `get_resolved_tenant_id`, `get_persona_service` | `PersonaService.salvar` | dict 200 |
| GET | `/personas/preview` | `personas.py:103` `listar_preview` | `get_current_user_id`, `get_preview_service` | `PreviewService.listar` | `list[dict]` 200 |
| DELETE | `/personas/preview` | `personas.py:111` `limpar_preview` | idem | `PreviewService.limpar` | `{status: ok}` |
| PUT | `/personas/preview/{preview_id}` | `personas.py:119` `atualizar_preview` | idem | `PreviewService.atualizar` | 200 / 404 |
| DELETE | `/personas/preview/{preview_id}` | `personas.py:129` `deletar_preview_item` | idem | `PreviewService.deletar` | 200 / 404 |
| POST | `/personas/gerar-atributos` | `personas.py:140` `gerar_atributos` | `get_current_user_id`, `get_resolved_tenant_id`, `get_persona_service`, `get_llm` | `PersonaService.gerar_atributos` (sob `generation_usage_scope`) | dict 200 / 400 |
| POST | `/personas/gerar-preview` | `personas.py:161` `gerar_preview` | `get_current_user_id`, `get_resolved_tenant_id`, `get_preview_service`, `get_llm` | `PreviewService.gerar_preview` | `{perfis, total}` 200 / 400 |
| POST | `/personas/gerar-direto` | `personas.py:183` `gerar_direto` | `get_current_user_id`, `get_resolved_tenant_id`, `get_persona_generation_service`, `get_llm` | `PersonaGenerationService.gerar_direto_sse` | SSE (heartbeat) / 400 |
| POST | `/personas/gerar-direto/ticket` | `personas.py:213` `emitir_ticket_gerar_direto` | `get_current_user_id`, `get_resolved_tenant_id`, `get_gerar_direto_stream_service` | `GerarDiretoStreamService.emitir` | `{ticket, expires_in}` 200 / 400 |
| POST | `/personas/confirmar-preview` | `personas.py:228` `confirmar_preview` | `get_current_user_id`, `get_resolved_tenant_id`, `get_persona_generation_service`, `get_llm` | `PersonaGenerationService.confirmar_preview_sse` | SSE (sem heartbeat) |
| POST | `/personas/gerar` | `personas.py:245` `gerar_personas_automaticamente` | `get_current_user_id`, `get_resolved_tenant_id`, `get_persona_generation_service`, `get_llm` | `PersonaGenerationService.gerar_personas_sse` | SSE (sem heartbeat) / 400 |
| POST | `/personas/bulk-delete` | `personas.py:273` `deletar_personas_em_massa` | `get_current_user_id`, `get_persona_service` | `PersonaService.bulk_delete` | dict 200 / 400 / 409 |
| POST | `/personas/bulk-grupo` | `personas.py:284` `atualizar_grupo_em_massa` | idem | `PersonaService.bulk_grupo` | dict 200 / 400 |
| POST | `/personas/bulk-export` | `personas.py:295` `exportar_personas_em_massa` | idem | `PersonaService.por_ids` | `application/json` (1) ou `application/zip` (N) / 400 / 404 |
| GET | `/personas/{persona_id}` | `personas.py:340` `obter_persona` | `get_current_user_id`, `get_persona_service` | `PersonaService.obter` | `PersonaDetalheResponse` 200 / 404 |
| DELETE | `/personas/{persona_id}` | `personas.py:349` `deletar_persona` | idem | `PersonaService.deletar` | dict 200 / 404 / 409 |
| PATCH | `/personas/{persona_id}/grupo` | `personas.py:358` `atualizar_grupo_persona` | idem | `PersonaService.atualizar_grupo_persona` | `{status: ok}` / 404 |

### Visão geral: Rotas → Serviços → Adapters

```mermaid
flowchart LR
  subgraph R["Routers (pkg/adapters/http/routes)"]
    R_ent["entrevistas.py"]
    R_grp["grupos.py"]
    R_gst["personas_grupos_stream.py"]
    R_per["personas.py"]
    R_gds["personas_gerar_stream.py"]
    R_orq["orquestracao.py"]
    R_int["interno.py"]
    R_que["questionarios.py"]
    R_pes["pesquisas.py"]
    R_set["settings.py"]
    R_hea["health.py"]
  end
  subgraph S["Serviços (pkg/application)"]
    S_ent["EntrevistaService"]
    S_sin["SinteseService"]
    S_grp["GrupoService"]
    S_gst["GruposStreamService"]
    S_per["PersonaService"]
    S_pre["PreviewService"]
    S_gen["PersonaGenerationService"]
    S_gdt["GerarDiretoStreamService"]
    S_orq["OrquestracaoService"]
    S_ost["OrquestracaoStreamService"]
    S_jt["JobTicketService"]
    S_que["QuestionarioService"]
    S_set["SettingsService"]
  end
  subgraph A["Adapters / I/O"]
    A_uow["SQLAlchemyUnitOfWork + repositories"]
    A_pg[("Postgres schema personas")]
    A_redis[("Redis")]
    A_sqs[("SQS orquestracao")]
    A_llm["OpenAILLMClient (Azure/OpenAI)"]
    A_usage["ApiAppUsageClient -> api-app /internal/llm-usage"]
    A_pdf["pdf_export (FPDF)"]
    A_setup["PesquisaSetupStore"]
    A_job["RedisJobStore"]
    A_oai["api.openai.com /v1/models"]
  end
  R_ent --> S_ent
  R_ent --> S_sin
  R_ent --> A_setup
  R_ent --> A_pdf
  R_grp --> S_grp
  R_grp --> S_gst
  R_gst --> S_gst
  R_per --> S_per
  R_per --> S_pre
  R_per --> S_gen
  R_per --> S_gdt
  R_gds --> S_gdt
  R_gds --> S_gen
  R_orq --> S_orq
  R_orq --> S_ost
  R_orq --> S_jt
  R_int --> S_orq
  R_int --> A_usage
  R_que --> S_que
  R_que --> S_grp
  R_pes --> A_setup
  R_set --> S_set
  R_set --> A_oai
  R_hea --> A_pg
  S_ent --> A_uow
  S_ent --> A_llm
  S_sin --> A_uow
  S_sin --> A_llm
  S_sin --> S_ent
  S_grp --> A_uow
  S_grp --> S_gst
  S_gst --> A_redis
  S_gst --> A_uow
  S_per --> A_uow
  S_per --> A_llm
  S_pre --> A_uow
  S_pre --> A_llm
  S_gen --> A_uow
  S_gen --> A_llm
  S_gdt --> A_redis
  S_orq --> A_sqs
  S_orq --> A_job
  S_orq --> A_uow
  S_ost --> A_job
  S_que --> A_llm
  S_set --> A_uow
  A_setup --> A_redis
  A_job --> A_redis
  A_uow --> A_pg
  A_llm --> A_usage
```

---

### `pkg/adapters/http/routes/entrevistas.py`
> Rotas da pesquisa qualitativa (entrevistas v1 por upload, v2 por roteiro estruturado em SSE, síntese SSE, resultados, PDF e CRUD). Faz na borda HTTP a extração de texto do upload e a adoção do `pesquisa_id` cunhado em `/pesquisas/setup` (RN-008/009), e fecha a chave de setup no Redis ao fim do stream (RN-020). Depende de `EntrevistaService`, `SinteseService`, `PesquisaSetupStore`, `pdf_export`, `llm_usage_context`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_motivo_de_rejeicao(pesquisa_id, tenant_id, svc, store) -> str \| None` | 45 | Avalia as 3 condições de adoção do `pesquisa_id`, nesta ordem: presente e UUID válido; PK livre (`svc.entrevista_existe`); CAS no Redis (`store.adotar`). Devolve `None` se pode adotar, senão o motivo (`ausente`, `formato_invalido`, `id_ja_e_entrevista`, `nao_registrado_ou_ja_adotado`). | DB (SELECT id) / Redis (EVAL Lua) | `_entrevista_id_adotado` |
| `_entrevista_id_adotado(pesquisa_id, tenant_id, svc, store) -> str` | 74 | Devolve o `pesquisa_id` adotado ou um `uuid4()` novo. Nunca levanta; loga `pesquisa_id_rejeitado` quando o motivo não é `ausente`. | DB / Redis (via `_motivo_de_rejeicao`) | `iniciar_entrevista_v2`, `gerar_entrevista_v2` |
| `_com_encerramento(agen, store, pesquisa_id)` | 96 | Gerador assíncrono que repassa os chunks e, no `finally` (fim normal, exceção ou desconexão via `aclose()` do `sse._wrap`), chama `store.encerrar(pesquisa_id)`. | Redis (DEL `pesquisa_setup:{id}`) | `gerar_entrevista_v2`, `sintetizar_entrevista` |
| `_extrair_texto_roteiro(raw, filename) -> str` | 117 | Se `.pdf`, extrai texto com `pypdf.PdfReader`; senão decodifica tentando `utf-8`, `utf-8-sig`, `latin-1`. Erros devolvem `""`. | nenhum (CPU) | `iniciar_entrevista` |
| `iniciar_entrevista(arquivo, nome, persona_ids, ...)` | 135 | `POST /entrevistas/iniciar` (v1). Lê o upload, extrai o texto, cunha `entrevista_id` e, sob `generation_usage_scope(tenant, user, entrevista_id)`, chama `svc.iniciar_entrevista` e **aguarda** todo o processamento. | DB / LLM / api-app usage | HTTP |
| `iniciar_entrevista_v2(body, ...)` | 157 | `POST /entrevistas/v2/iniciar`. Normaliza o questionário (`perguntas_de_roteiro_estruturado`), resolve o id adotado e devolve SSE de `svc.iniciar_entrevista_v2_stream` dentro de `stream_com_escopo_de_uso`. Não encerra a chave de setup (isso fica no `/sintetizar`). | DB / LLM / Redis / api-app | HTTP |
| `gerar_entrevista_v2(body, ...)` | 183 | `POST /entrevistas/v2/gerar`. Igual ao v2/iniciar, mas o stream é o ponta-a-ponta `sintese.gerar_entrevista_stream` (geração → síntese → síntese geral → resultado), envolvido por `_com_encerramento`. | DB / LLM / Redis / api-app | HTTP |
| `progresso_entrevista(entrevista_id, ...)` | 214 | `GET /entrevistas/{id}/progresso`. Delegação direta, escopo pelo **dono** (`user_id`). | DB | HTTP |
| `resultados_entrevista(entrevista_id, ...)` | 223 | `GET /entrevistas/{id}/resultados`. Delegação direta, escopo por **tenant**. | DB | HTTP |
| `resultados_por_persona(entrevista_id, ...)` | 232 | `GET /entrevistas/{id}/resultados-por-persona`. Delegação, escopo pelo dono. | DB | HTTP |
| `sintetizar_entrevista(entrevista_id, ...)` | 241 | `POST /entrevistas/{id}/sintetizar`. SSE de `sintese.sintetizar_entrevista_stream` com escopo de uso (`correlation_id = entrevista_id`) e `_com_encerramento`. | DB / LLM / Redis / api-app | HTTP |
| `exportar_pdf(entrevista_id, ...)` | 268 | `GET /entrevistas/{id}/pdf`. Busca a tupla de dados, gera o PDF num executor e responde `application/pdf` com `Content-Disposition: attachment`. | DB / CPU (executor) | HTTP |
| `excluir_entrevista(entrevista_id, ...)` | 284 | `DELETE /entrevistas/{id}`. Soft delete por tenant. | DB | HTTP |
| `obter_entrevista(entrevista_id, ...)` | 293 | `GET /entrevistas/{id}`. Dados para edição, por tenant. | DB | HTTP |
| `atualizar_entrevista(entrevista_id, payload, ...)` | 302 | `PUT /entrevistas/{id}`. `json.loads(payload.roteiro)` (JSON inválido → 500 não tratado) e delega. | DB | HTTP |
| `listar_entrevistas(...)` | 313 | `GET /entrevistas`. Lista por tenant (não deletadas). | DB | HTTP |

#### Cadeias de chamadas

- `POST /personas/entrevistas/iniciar` → `iniciar_entrevista()` (routes/entrevistas.py:135)
  - `Depends(get_current_user_id)` (auth.py:61); `Depends(get_resolved_tenant_id)` (auth.py:136)
  - `Depends(get_entrevista_service)` (dependencies.py:113) monta `EntrevistaService(get_uow(), get_uow, max_workers=interview_max_workers)`
  - `Depends(get_llm)` (dependencies.py:43) → `get_llm_client(settings, usage_sink=get_usage_client(...))` (openai_client.py:461)
  - `_extrair_texto_roteiro()` (entrevistas.py:117) → pypdf
  - `generation_usage_scope(tenant, user, entrevista_id)` (llm_usage_context.py:64)
  - `EntrevistaService.iniciar_entrevista()` (application/entrevista_service.py:512)
    - `PayloadVazio` (400) se texto vazio; `roteiro.parse_roteiro()` (application/roteiro.py:43); `RoteiroVazio` (422) se sem perguntas
    - `uow.entrevistas.criar()` → `SQLAlchemyEntrevistaRepository.criar` (repositories.py:626) → INSERT `personas.entrevistas`; `commit`
    - `_processar_personas()` (entrevista_service.py:562)
      - `uow.personas.para_entrevista(user_id, ids)` (repositories.py:105) → SELECT `personas.personas` WHERE `user_id`
      - `uow.entrevistas.atualizar_status()` (repositories.py:630) → UPDATE status `processando`
      - `asyncio.gather` de `_processar_uma_persona()` (entrevista_service.py:227) com `Semaphore(max_workers)`, cada um com UoW próprio:
        - `criar_status_persona` (repositories.py:730) → INSERT `entrevista_persona_status`
        - `_resolver_prompt_simulacao` (entrevista_service.py:151) → eventualmente `personas.atualizar_calibracao` (repositories.py:192) → UPDATE
        - `llm.chat(...)` sob `llm_operation_scope(OP_QUALI_INTERVIEW_PERSONA)` → `OpenAILLMClient.chat` (openai_client.py:312) → Azure/OpenAI `chat.completions.create` → `_publish_usage` → `POST api-app /internal/llm-usage`
        - `inserir_respostas` (repositories.py:773) → INSERT `respostas_entrevista`; `incrementar_processadas` (repositories.py:649) → UPDATE; `atualizar_status_persona` (repositories.py:745)
        - erro → `_registrar_erro_persona` (entrevista_service.py:215)
      - `atualizar_status(status=concluido, processadas=ok)` → UPDATE
    - retorna `{entrevista_id, perguntas_encontradas, blocos}`
- `POST /personas/entrevistas/v2/iniciar` → `iniciar_entrevista_v2()` (entrevistas.py:157)
  - Depends: user_id, tenant_id, `get_entrevista_service`, `get_llm`, `get_pesquisa_setup_store` (dependencies.py:80) → `PesquisaSetupStore(get_redis_async_client(), ttl)`
  - Validação Pydantic de `IniciarEntrevistaV2Body` (422); `perguntas_de_roteiro_estruturado()` (roteiro.py:77)
  - `_entrevista_id_adotado()` (entrevistas.py:74) → `EntrevistaService.entrevista_existe` (entrevista_service.py:717) → `SQLAlchemyEntrevistaRepository.existe` (repositories.py:543) → SELECT; `PesquisaSetupStore.adotar` (pesquisa_setup_store.py:77) → Redis EVAL (CAS `tenant` → `adotado:{tenant}`)
  - `sse_response(stream_com_escopo_de_uso(EntrevistaService.iniciar_entrevista_v2_stream(...)))` (sse.py:101; llm_usage_context.py:128; entrevista_service.py:696)
    - `_iniciar_entrevista_v2_events()` (entrevista_service.py:605): INSERT entrevista + SELECT personas → evento `iniciada`; sem personas → `error`; senão UPDATE `processando`, workers `_processar_uma_persona` (mesma cadeia do v1) publicando numa `asyncio.Queue` → um evento `progress` por persona concluída → UPDATE `concluido` → `done`
- `POST /personas/entrevistas/v2/gerar` → `gerar_entrevista_v2()` (entrevistas.py:183)
  - Depends como o v2/iniciar + `get_sintese_service` (dependencies.py:119) → `SinteseService(get_uow)`
  - `_entrevista_id_adotado()` (idem)
  - `sse_response(_com_encerramento(stream_com_escopo_de_uso(SinteseService.gerar_entrevista_stream(svc, ...))))`
    - `SinteseService.gerar_entrevista_stream()` (application/sintese_service.py:332)
      - fase geração: `EntrevistaService._iniciar_entrevista_v2_events()` (entrevista_service.py:605) traduzidos por `_evento_geracao` (sintese_service.py:281) — `iniciada` repassado, `progress` com `fase=geracao` e pct 0–60, `error` encerra, `done` é engolido
      - fase síntese: `_fase_sintese()` (sintese_service.py:298) → `_sintetizar_events()` (sintese_service.py:158)
        - `uow.entrevistas.obter(id, user_id)` (repositories.py:521) → SELECT (escopo do dono)
        - `_coletar_bloco_data()` (sintese_service.py:51) → `entrevistas.blocos` (repositories.py:792) + `respostas_por_bloco` (repositories.py:801)
        - por bloco: `_sintetizar_bloco` (sintese_service.py:121) → `llm.structured(SinteseBlocoOut)` (openai_client.py:431) sob `OP_QUALI_SYNTHESIS_BLOCK` → `sinteses.salvar_sintese` (repositories.py:1073) → INSERT/UPSERT
        - por pergunta: `_sintetizar_pergunta` (sintese_service.py:137) → `llm.chat` sob `OP_QUALI_SYNTHESIS_QUESTION` → `sinteses.salvar_sintese_pergunta` (repositories.py:1117)
      - fase síntese geral: `_fase_sintese_geral()` (sintese_service.py:312) → `gerar_sintese_geral()` (sintese_service.py:200): lê `get_sinteses`/`get_sinteses_perguntas` (repositories.py:1023/1138) + `respostas_por_persona` (repositories.py:909) → `llm.structured(SinteseGeralOut)` sob `OP_QUALI_SYNTHESIS_OVERALL` → `salvar_sintese_geral` (repositories.py:1160)
      - fase resultado: `_fase_resultado()` (sintese_service.py:323) → `EntrevistaService.resultados_entrevista()` (entrevista_service.py:938) → evento `resultado`
    - `finally` de `_com_encerramento` → `PesquisaSetupStore.encerrar` (pesquisa_setup_store.py:102) → Redis DEL
- `GET /personas/entrevistas/{id}/progresso` → `progresso_entrevista()` (entrevistas.py:214)
  - `EntrevistaService.progresso_entrevista()` (entrevista_service.py:728) → `SQLAlchemyEntrevistaRepository.progresso` (repositories.py:587) → SELECT `entrevistas` (por `user_id`, não deletada) + SELECT `entrevista_persona_status`; `None` → `EntrevistaNaoEncontrada` (404)
- `GET /personas/entrevistas/{id}/resultados` → `resultados_entrevista()` (entrevistas.py:223)
  - `EntrevistaService.resultados_entrevista()` (entrevista_service.py:938)
    - `_agregar_resultados_v2()` (entrevista_service.py:864) → `_fetch_resultado_agregado` (entrevista_service.py:934) → `SQLAlchemyEntrevistaRepository.resultado_agregado` (repositories.py:569) → `SELECT personas.f_resultado_entrevista(:id)` (função SQL, 1 round-trip)
    - `row.tenant_id != tenant_id` → 404; `_agregar_amostra` (entrevista_service.py:296, CPU)
- `GET /personas/entrevistas/{id}/resultados-por-persona` → `resultados_por_persona()` (entrevistas.py:232)
  - `EntrevistaService.resultados_por_persona()` (entrevista_service.py:971) → `entrevistas.obter(id, user_id)` (posse; 404) → `_agregar_resultados()` (entrevista_service.py:767): 5 leituras paralelas com UoW próprio (`obter_por_id` repositories.py:557, `respostas_por_persona` :909, `get_sinteses_e_citacoes` :1043, `get_sinteses_perguntas` :1138, `get_sintese_geral` :1175)
- `POST /personas/entrevistas/{id}/sintetizar` → `sintetizar_entrevista()` (entrevistas.py:241)
  - `SinteseService.sintetizar_entrevista_stream()` (sintese_service.py:194) → `_sintetizar_events()` (cadeia descrita acima; entrevista não encontrada vira evento `error`, não 404) → evento final `done` com `sinteses` e `sinteses_perguntas`
  - `finally` → `PesquisaSetupStore.encerrar` → Redis DEL (no-op se a chave não existir)
- `GET /personas/entrevistas/{id}/pdf` → `exportar_pdf()` (entrevistas.py:268)
  - `EntrevistaService.dados_para_pdf()` (entrevista_service.py:1048) → `entrevistas.obter(id, user_id)` (404) → `SQLAlchemyEntrevistaRepository.dados_para_pdf` (repositories.py:968) → SELECT entrevista + respostas JOIN personas + sínteses
  - `pdf_export.gerar_pdf_async()` (adapters/pdf/pdf_export.py:225) → `run_in_executor(gerar_pdf_entrevista)` (pdf_export.py:198, FPDF)
  - `pdf_export.nome_arquivo_pdf()` (pdf_export.py:220)
- `DELETE /personas/entrevistas/{id}` → `excluir_entrevista()` (entrevistas.py:284) → `EntrevistaService.excluir_entrevista()` (entrevista_service.py:989) → `soft_delete` (repositories.py:681) → UPDATE `deletado_em` (por tenant); falso → 404
- `GET /personas/entrevistas/{id}` → `obter_entrevista()` (entrevistas.py:293) → `EntrevistaService.obter_entrevista_para_edicao()` (entrevista_service.py:997) → `obter_por_tenant` (repositories.py:532) + `grupos_da_entrevista` (repositories.py:717)
- `PUT /personas/entrevistas/{id}` → `atualizar_entrevista()` (entrevistas.py:302) → `EntrevistaService.atualizar_entrevista()` (entrevista_service.py:1011) → `PayloadVazio` (400) se nada a mudar → `entrevistas.atualizar` (repositories.py:656) → UPDATE por tenant (404 se `None`) → `grupos_da_entrevista`
- `GET /personas/entrevistas` → `listar_entrevistas()` (entrevistas.py:313) → `EntrevistaService.listar_entrevistas()` (entrevista_service.py:1036) → `entrevistas.listar(tenant)` (repositories.py:510) → SELECT não deletadas

#### Diagramas

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente (web)
  participant GW as Gateway
  participant RT as routes/entrevistas.py
  participant AU as auth.py
  participant ST as PesquisaSetupStore
  participant ES as EntrevistaService
  participant SS as SinteseService
  participant DB as Postgres
  participant RD as Redis
  participant LLM as Azure OpenAI
  participant APP as api-app usage
  C->>GW: POST /api/personas/entrevistas/v2/gerar
  GW->>RT: POST /personas/entrevistas/v2/gerar com headers x-user-sub e x-tenant-id
  RT->>AU: get_current_user_id e get_resolved_tenant_id
  alt sem x-user-sub ou tenant
    AU-->>C: 401
  else mjv-member sem atribuicao
    AU-->>C: 403
  end
  RT->>ES: entrevista_existe(pesquisa_id)
  ES->>DB: SELECT id FROM entrevistas
  RT->>ST: adotar(pesquisa_id, tenant)
  ST->>RD: EVAL CAS tenant para adotado
  Note over RT: rejeitado vira uuid4, nunca erro HTTP
  RT-->>C: 200 text/event-stream
  RT->>SS: gerar_entrevista_stream
  SS->>ES: _iniciar_entrevista_v2_events
  ES->>DB: INSERT entrevistas e SELECT personas
  ES-->>C: data type iniciada
  loop cada persona em paralelo
    ES->>LLM: chat OP_QUALI_INTERVIEW_PERSONA
    LLM-->>ES: respostas
    ES->>APP: POST /internal/llm-usage
    ES->>DB: INSERT respostas_entrevista e UPDATE status
    ES-->>C: data type progress fase geracao
  end
  loop cada bloco e pergunta
    SS->>LLM: structured ou chat de sintese
    SS->>DB: salvar_sintese e salvar_sintese_pergunta
    SS-->>C: data type progress fase sintese
  end
  SS->>LLM: structured SinteseGeralOut
  SS->>DB: salvar_sintese_geral
  SS-->>C: data type progress fase sintese_geral
  SS->>ES: resultados_entrevista
  ES->>DB: SELECT personas.f_resultado_entrevista
  SS-->>C: data type resultado
  RT->>ST: encerrar no finally
  ST->>RD: DEL pesquisa_setup
```

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/entrevistas.py
  participant ES as EntrevistaService
  participant DB as Postgres
  participant PDF as pdf_export
  C->>RT: GET /personas/entrevistas/ID/pdf
  RT->>ES: dados_para_pdf(id, user_id)
  ES->>DB: SELECT entrevistas WHERE id e user_id
  alt nao e do usuario ou nao existe
    ES-->>C: 404 EntrevistaNaoEncontrada
  else encontrada
    ES->>DB: SELECT respostas, personas e sinteses
    ES-->>RT: row, respostas, sinteses, sinteses_perguntas
    RT->>PDF: gerar_pdf_async em executor
    PDF-->>RT: bytes
    RT-->>C: 200 application/pdf attachment
  end
```

---

### `pkg/adapters/http/routes/grupos.py`
> CRUD de grupos de personas (escopo por tenant) e emissão do ticket do SSE de grupos. Cada escrita publica `changed` no canal Redis `personas_grupos:{user_id}` via `GrupoService._publicar` → `GruposStreamService.publicar_mudanca`. Depende de `GrupoService`, `GruposStreamService`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `emitir_ticket_stream_grupos(payload, user, user_id, stream)` | 27 | `POST /grupos/stream/ticket`. Emite JWT HS256 (`sub=user_id`, `tenant=user.tenant_id`, `tab`, `jti`, `exp`) para o `EventSource`. Usa `user_id` (e não `user.sub`) para casar com o canal de publicação. | nenhum (só assina JWT) | HTTP |
| `listar_grupos(user, svc)` | 42 | `GET /grupos`. Lista grupos do tenant com agregação de personas. | DB | HTTP |
| `criar_grupo(payload, user, user_id, svc)` | 51 | `POST /grupos` (201). Cria grupo com `user_id` = dono e `tenant_id = user.tenant_id`. | DB / Redis (PUBLISH) | HTTP |
| `atualizar_grupo(grupo_id, payload, user, user_id, svc)` | 75 | `PATCH /grupos/{id}`. Atualiza campos não nulos, escopo por tenant; 404 se não existir no tenant. | DB / Redis (PUBLISH) | HTTP |
| `listar_personas_grupo(grupo_id, svc)` | 95 | `GET /grupos/{id}/personas`. Lista personas do grupo. **Sem `Depends` de identidade** e o repositório filtra só por `grupo_id`. | DB | HTTP |
| `deletar_grupo(grupo_id, user, user_id, svc)` | 103 | `DELETE /grupos/{id}` (204). Bloqueia (409) se alguma persona do grupo está em entrevista `processando`; senão desassocia personas e apaga. | DB / Redis (PUBLISH) | HTTP |

#### Cadeias de chamadas

- `POST /personas/grupos/stream/ticket` → `emitir_ticket_stream_grupos()` (routes/grupos.py:27)
  - `Depends(get_current_user)` (auth.py:45) → `_resolve_tenant_id` (auth.py:76) [→ `SQLAlchemyUserDirectory` (user_directory.py:36/64) só para MJV]
  - `Depends(get_grupos_stream_service)` (dependencies.py:56) → `GruposStreamService(get_redis_async_client(), get_uow, ticket_secret, ticket_ttl, heartbeat)`
  - `GruposStreamService.emitir()` (application/grupos_stream_service.py:48) → `jwt.encode` HS256
- `GET /personas/grupos` → `listar_grupos()` (grupos.py:42)
  - `Depends(get_grupo_service)` (dependencies.py:92) → `GrupoService(get_uow(), get_grupos_stream_service())`
  - `GrupoService.listar()` (application/grupo_service.py:28) → `SQLAlchemyGrupoRepository.listar(tenant)` (repositories.py:274) → SELECT `grupos_persona` LEFT JOIN `personas` (mesmo `grupo_id` e `user_id`) com `array_agg`/`count`/`max`, GROUP BY
- `POST /personas/grupos` → `criar_grupo()` (grupos.py:51)
  - `GrupoService.criar()` (grupo_service.py:57) → `grupos.criar` (repositories.py:336) → INSERT `grupos_persona`; `commit`
  - `GrupoService._publicar()` (grupo_service.py:24) → `GruposStreamService.publicar_mudanca()` (grupos_stream_service.py:108) → Redis `PUBLISH personas_grupos:{user_id} changed` (RedisError só loga)
- `PATCH /personas/grupos/{grupo_id}` → `atualizar_grupo()` (grupos.py:75)
  - `GrupoService.atualizar()` (grupo_service.py:97) → `grupos.atualizar(grupo_id, tenant)` (repositories.py:342) → SELECT + UPDATE; `None` → `GrupoNaoEncontrado` (404) → `commit` → `_publicar`
- `GET /personas/grupos/{grupo_id}/personas` → `listar_personas_grupo()` (grupos.py:95)
  - `GrupoService.listar_personas_grupo()` (grupo_service.py:53) → `SQLAlchemyPersonaRepository.por_grupo` (repositories.py:95) → SELECT `personas` WHERE `grupo_id` (sem filtro de tenant/usuário)
- `DELETE /personas/grupos/{grupo_id}` → `deletar_grupo()` (grupos.py:103)
  - `GrupoService.deletar()` (grupo_service.py:133)
    - `grupos.entrevistas_ativas_do_grupo` (repositories.py:393) → SELECT DISTINCT entrevistas `processando` das personas do grupo; não vazio → `PersonaEmEntrevistaAtiva` (409)
    - `grupos.deletar(grupo_id, tenant)` (repositories.py:374) → UPDATE `personas SET grupo_id=NULL` + DELETE `grupos_persona`; falso → 404
    - `commit` → `_publicar` → Redis PUBLISH

#### Diagrama

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/grupos.py
  participant AU as auth.py
  participant GS as GrupoService
  participant DB as Postgres
  participant BUS as GruposStreamService
  participant RD as Redis
  C->>RT: DELETE /personas/grupos/ID
  RT->>AU: get_current_user e get_current_user_id
  RT->>GS: deletar(grupo_id, tenant, user_id)
  GS->>DB: entrevistas_ativas_do_grupo
  alt ha entrevista processando
    GS-->>C: 409 PersonaEmEntrevistaAtiva
  else livre
    GS->>DB: SELECT grupo do tenant
    alt nao existe no tenant
      GS-->>C: 404 GrupoNaoEncontrado
    else existe
      GS->>DB: UPDATE personas grupo_id NULL e DELETE grupo
      GS->>DB: COMMIT
      GS->>BUS: publicar_mudanca(user_id)
      BUS->>RD: PUBLISH personas_grupos user_id changed
      RT-->>C: 204
    end
  end
```

---

### `pkg/adapters/http/routes/personas_grupos_stream.py`
> SSE de longa duração da lista de grupos, autenticado só pelo ticket (o `EventSource` não manda headers). Usa `StreamingResponse` direto (não `sse_response`): o heartbeat é feito pelo próprio serviço via timeout do `pubsub.get_message`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `stream_grupos(ticket, request, stream)` | 20 | `GET /grupos/stream?ticket=`. Valida o ticket (uso único) obtendo `(sub, tenant)` e devolve `text/event-stream` com `stream.stream_eventos(sub, tenant, request)`. `TicketInvalido` → 401. | Redis (SET NX, SUBSCRIBE) / DB (snapshot) | HTTP |

#### Cadeia de chamadas

- `GET /personas/grupos/stream?ticket=…` → `stream_grupos()` (routes/personas_grupos_stream.py:20)
  - `Depends(get_grupos_stream_service)` (dependencies.py:56)
  - `GruposStreamService.validar()` (grupos_stream_service.py:84) → `jwt.decode` HS256 (401 se inválido/sem `jti`/`sub`/`tenant`) → `_reservar_uso()` (grupos_stream_service.py:67) → Redis `SET sse_ticket_used:{jti} 1 NX EX ttl+5` (fail-open em RedisError); já usado → 401
  - `GruposStreamService.stream_eventos()` (grupos_stream_service.py:114)
    - `uow.grupos.listar(tenant)` (repositories.py:274) → evento inicial `data: [snapshot]`
    - Redis `SUBSCRIBE personas_grupos:{sub}`; laço: `get_message(timeout=heartbeat)` → mensagem → novo snapshot do banco; sem mensagem → `: ping`; RedisError → re-subscribe + `: ping`; `request.is_disconnected()` → sai
    - `finally`: `unsubscribe` + `aclose`

#### Diagrama

```mermaid
sequenceDiagram
  autonumber
  participant C as Browser EventSource
  participant RT1 as routes/grupos.py
  participant RT2 as routes/personas_grupos_stream.py
  participant GSS as GruposStreamService
  participant RD as Redis
  participant DB as Postgres
  C->>RT1: POST /personas/grupos/stream/ticket com Bearer via gateway
  RT1->>GSS: emitir(user_id, tab_id, tenant)
  GSS-->>C: ticket JWT HS256 e expires_in
  C->>RT2: GET /personas/grupos/stream?ticket=T
  RT2->>GSS: validar(ticket)
  GSS->>RD: SET sse_ticket_used jti NX
  alt assinatura invalida ou ticket ja usado
    GSS-->>C: 401 TicketInvalido
  else ok
    RT2-->>C: 200 text/event-stream
    GSS->>DB: grupos.listar(tenant)
    GSS-->>C: data snapshot
    GSS->>RD: SUBSCRIBE personas_grupos user_id
    loop ate desconectar
      alt chegou changed
        GSS->>DB: grupos.listar(tenant)
        GSS-->>C: data snapshot
      else timeout do heartbeat
        GSS-->>C: ping
      end
    end
    GSS->>RD: UNSUBSCRIBE
  end
```

---

### `pkg/adapters/http/routes/personas.py`
> CRUD de personas (escopo do dono), preview (geração de perfis sem identidade), geração via LLM (síncrona e em SSE), emissão de ticket do gerar-direto, operações em massa e export JSON/ZIP. Registra `""` e `"/"` para evitar 307, e a rota curinga `/{persona_id}` por último. Depende de `PersonaService`, `PreviewService`, `PersonaGenerationService`, `GerarDiretoStreamService`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_validar_quantidade(quantidade) -> None` | 61 | `HTTPException(400)` se fora de 1..20 (`MAX_PERSONAS_POR_REQUISICAO`). | nenhum | `gerar_atributos`, `gerar_preview`, `gerar_direto`, `emitir_ticket_gerar_direto`, `gerar_personas_automaticamente` |
| `_safe_persona_filename(nome, fallback) -> str` | 69 | Remove `<>:"/\\\|?*`, troca espaços por `_`, corta em 60 caracteres; vazio → fallback. | nenhum | `exportar_personas_em_massa` |
| `listar_personas(user_id, svc)` | 82 | `GET /personas` e `/personas/`. Resumo das personas do dono. | DB | HTTP |
| `salvar_persona(payload, user_id, tenant_id, svc)` | 91 | `POST /personas` e `/personas/`. Cria persona com `nome`/`dados`. | DB | HTTP |
| `listar_preview(user_id, pv)` | 103 | `GET /preview`. Perfis em preview do usuário. | DB | HTTP |
| `limpar_preview(user_id, pv)` | 111 | `DELETE /preview`. Apaga todo o preview do usuário. | DB | HTTP |
| `atualizar_preview(preview_id, payload, user_id, pv)` | 119 | `PUT /preview/{id}`. Substitui o `perfil`; 404 se não for do usuário. | DB | HTTP |
| `deletar_preview_item(preview_id, user_id, pv)` | 129 | `DELETE /preview/{id}`; 404 se não for do usuário. | DB | HTTP |
| `gerar_atributos(payload, user_id, tenant_id, svc, llm)` | 140 | `POST /gerar-atributos`. Valida quantidade e, sob `generation_usage_scope(..., uuid4)`, gera os atributos do briefing (etapa 1). | LLM / api-app | HTTP |
| `gerar_preview(payload, user_id, tenant_id, pv, llm)` | 161 | `POST /gerar-preview`. Gera perfis básicos via LLM, persiste em `preview_personas` e devolve `{perfis, total}`. | LLM / DB / api-app | HTTP |
| `gerar_direto(payload, request, user_id, tenant_id, gen, llm)` | 183 | `POST /gerar-direto`. SSE de geração completa (perfis + identidades) com heartbeat e detecção de desconexão. | LLM / DB / api-app | HTTP |
| `emitir_ticket_gerar_direto(payload, user_id, tenant_id, svc)` | 213 | `POST /gerar-direto/ticket`. Emite JWT de uso único e guarda o payload no Redis por `jti`. | Redis (SET EX) | HTTP |
| `confirmar_preview(user_id, tenant_id, gen, llm)` | 228 | `POST /confirmar-preview`. SSE que transforma os previews em personas completas e limpa o preview. Sem heartbeat nem `request`. | LLM / DB / api-app | HTTP |
| `gerar_personas_automaticamente(payload, user_id, tenant_id, gen, llm)` | 245 | `POST /gerar`. SSE de geração sequencial (uma persona por vez). Sem heartbeat nem `request`. | LLM / DB / api-app | HTTP |
| `deletar_personas_em_massa(payload, user_id, svc)` | 273 | `POST /bulk-delete`. 400 se `ids` vazio; 409 se alguma persona estiver em entrevista ativa. | DB | HTTP |
| `atualizar_grupo_em_massa(payload, user_id, svc)` | 284 | `POST /bulk-grupo`. 400 se `ids` vazio; atualiza a coluna textual `grupo`. | DB | HTTP |
| `exportar_personas_em_massa(payload, user_id, svc)` | 295 | `POST /bulk-export`. 1 persona → JSON (`persona_<nome>.json`); N → ZIP em memória (`personas_export.zip`) com nomes deduplicados; 404 se nada encontrado. | DB / CPU | HTTP |
| `obter_persona(persona_id, user_id, svc)` | 340 | `GET /{persona_id}` (`PersonaDetalheResponse`). 404 se não for do dono. | DB | HTTP |
| `deletar_persona(persona_id, user_id, svc)` | 349 | `DELETE /{persona_id}`. 409 se em entrevista ativa; 404 se não for do dono. | DB | HTTP |
| `atualizar_grupo_persona(persona_id, payload, user_id, svc)` | 358 | `PATCH /{persona_id}/grupo`. Atualiza a coluna `grupo`; 404 se não for do dono. | DB | HTTP |

#### Cadeias de chamadas

- `GET /personas` → `listar_personas()` (routes/personas.py:82)
  - `Depends(get_persona_service)` (dependencies.py:52) → `PersonaService(get_uow())`
  - `PersonaService.listar()` (application/persona_service.py:30) → `SQLAlchemyPersonaRepository.listar(user_id)` (repositories.py:66) → SELECT `personas` WHERE `user_id` ORDER BY `criado_em` DESC → `Persona.resumo()`
- `POST /personas` → `salvar_persona()` (personas.py:91)
  - `PersonaService.salvar()` (persona_service.py:41) → `personas.criar` (repositories.py:132) → `_tenant_efetivo` (repositories.py:114; usa o tenant da requisição) → INSERT; `commit`
- `GET|DELETE /personas/preview`, `PUT|DELETE /personas/preview/{id}` → `listar_preview` / `limpar_preview` / `atualizar_preview` / `deletar_preview_item` (personas.py:103/111/119/129)
  - `Depends(get_preview_service)` (dependencies.py:105) → `PreviewService(get_uow())`
  - `PreviewService.listar|limpar|atualizar|deletar` (application/preview_service.py:46/74/60/67) → `SQLAlchemyPreviewRepository.listar|limpar|atualizar|deletar` (repositories.py:447/483/457/470) → SELECT/DELETE/UPDATE em `preview_personas` por `user_id`; falso → `PreviewNaoEncontrado` (404)
- `POST /personas/gerar-atributos` → `gerar_atributos()` (personas.py:140)
  - `_validar_quantidade` (400); `generation_usage_scope(tenant, user, uuid4)`
  - `PersonaService.gerar_atributos()` (persona_service.py:115) → `GeradorPersonas(make_camada(llm))._gerar_atributos(...)` sob `llm_operation_scope(OP_PERSONA_ATTRIBUTES)` (application/geracao/gerador_personas.py) → `OpenAILLMClient.structured/chat` → Azure OpenAI → api-app usage
- `POST /personas/gerar-preview` → `gerar_preview()` (personas.py:161)
  - `PreviewService.gerar_preview()` (preview_service.py:18) → `GeradorPersonas._gerar_perfis_basicos(quantidade, atributos)` sob `OP_PERSONA_PROFILES` → LLM → `previews.salvar` (repositories.py:410) → INSERT `preview_personas`; `commit`
- `POST /personas/gerar-direto` → `gerar_direto()` (personas.py:183)
  - `Depends(get_persona_generation_service)` (dependencies.py:109) → `PersonaGenerationService(get_uow, concurrency=personas_concurrency)`
  - `sse_response(stream_com_escopo_de_uso(PersonaGenerationService.gerar_direto_sse(...)), request, heartbeat=sse_heartbeat_interval_seconds)`
    - `gerar_direto_sse()` (application/persona_generation.py:380): **força `llm.model = 'gpt-5.4'`** → evento `perfis` (`calcular_progresso`) → `_gerar_perfis_basicos` (LLM, `OP_PERSONA_PROFILES`; `PersonaCountError` → evento `erro`) → N `_worker_persona` concorrentes (`Semaphore(concurrency)`) que publicam numa fila → eventos `progresso` com `progresso_percentual`/`etapa_global_atual`/`total_etapas` → `concluido`
    - `_worker_persona()` (persona_generation.py:104): etapas `voz`, `narrativa` (`OP_PERSONA_NARRATIVE`), `personalidade_axiomas`, `conhecimento_ignorancia`, `ancoras_midia`, `resumo` (`OP_PERSONA_SUMMARY`), `prompt` — cada uma com chamada LLM → `personas.inserir` (repositories.py:139) → INSERT `personas`; `commit` → item interno `resultado` na fila; erro → evento `progresso` com `sub_etapa=erro`
- `POST /personas/gerar-direto/ticket` → `emitir_ticket_gerar_direto()` (personas.py:213)
  - `Depends(get_gerar_direto_stream_service)` (dependencies.py:69) → `GerarDiretoStreamService(get_redis_async_client(), ticket_secret, ticket_ttl=gerar_direto_ticket_ttl_seconds)`
  - `GerarDiretoStreamService.emitir()` (application/gerar_direto_stream_service.py:47) → `jwt.encode` (`sub`, `tenant`, `jti`, `exp`) + Redis `SET gerar_direto_payload:{jti} <payload> EX ttl`
- `POST /personas/confirmar-preview` → `confirmar_preview()` (personas.py:228)
  - `PersonaGenerationService.confirmar_preview_sse()` (persona_generation.py:444) → `previews.listar(user)` (repositories.py:447); vazio → `PayloadVazio` **levantado já dentro do stream** (vira evento `{"tipo":"erro"}` do `sse._wrap`, não 400) → evento inicial `narrativa` → `_worker_persona(skip_perfis=True)` sequencial via `_drenar_sequencial` (persona_generation.py:338) → `previews.limpar` (repositories.py:483) → `concluido`
- `POST /personas/gerar` → `gerar_personas_automaticamente()` (personas.py:245)
  - `PersonaGenerationService.gerar_personas_sse()` (persona_generation.py:351) → evento `perfis` → `_gerar_perfis_basicos` (LLM) → para cada perfil, `_worker_persona` + `_drenar_sequencial` (uma por vez) → `concluido`
- `POST /personas/bulk-delete` → `deletar_personas_em_massa()` (personas.py:273)
  - `PersonaService.bulk_delete()` (persona_service.py:88) → `bloqueios_em_pesquisa_ativa` (repositories.py:251) → SELECT status JOIN entrevistas `processando`; não vazio → 409 → `personas.bulk_delete` (repositories.py:210) → `_apagar_filhos_persona` (repositories.py:145: DELETE `respostas_entrevista`, `entrevista_persona_status`) + DELETE `personas` do dono; `commit`
- `POST /personas/bulk-grupo` → `atualizar_grupo_em_massa()` (personas.py:284) → `PersonaService.bulk_grupo()` (persona_service.py:103) → `personas.bulk_grupo` (repositories.py:233) → UPDATE `grupo` WHERE ids e `user_id`
- `POST /personas/bulk-export` → `exportar_personas_em_massa()` (personas.py:295) → `PersonaService.por_ids()` (persona_service.py:111) → `personas.por_ids(ids, user_id)` (repositories.py:86) → SELECT → JSON ou `zipfile.ZipFile` em `BytesIO` → `StreamingResponse`
- `GET /personas/{id}` → `obter_persona()` (personas.py:340) → `PersonaService.obter()` (persona_service.py:34) → `personas.obter(id, user)` (repositories.py:76); `None` → 404 → `Persona.detalhe()`
- `DELETE /personas/{id}` → `deletar_persona()` (personas.py:349) → `PersonaService.deletar()` (persona_service.py:65) → `bloqueios_em_pesquisa_ativa` (409) → `personas.deletar` (repositories.py:162: DELETE filhos + persona); falso → 404
- `PATCH /personas/{id}/grupo` → `atualizar_grupo_persona()` (personas.py:358) → `PersonaService.atualizar_grupo_persona()` (persona_service.py:79) → `personas.atualizar_grupo` (repositories.py:176) → UPDATE; falso → 404

#### Diagramas

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/personas.py
  participant AU as auth.py
  participant GEN as PersonaGenerationService
  participant LLM as Azure OpenAI
  participant APP as api-app usage
  participant DB as Postgres
  C->>RT: POST /personas/gerar-direto com GeradorPayload
  RT->>AU: get_current_user_id e get_resolved_tenant_id
  alt quantidade fora de 1..20
    RT-->>C: 400
  end
  RT-->>C: 200 text/event-stream com heartbeat
  RT->>GEN: gerar_direto_sse dentro de stream_com_escopo_de_uso
  GEN-->>C: data tipo progresso etapa perfis
  GEN->>LLM: _gerar_perfis_basicos OP_PERSONA_PROFILES
  LLM-->>GEN: perfis
  GEN->>APP: POST /internal/llm-usage
  par workers concorrentes por persona
    loop voz, narrativa, personalidade, conhecimento, ancoras, resumo, prompt
      GEN->>LLM: chamada da sub etapa
      GEN-->>C: data tipo progresso com progresso_percentual
    end
    GEN->>DB: INSERT personas e COMMIT
  end
  GEN-->>C: data tipo concluido com personas
```

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/personas.py
  participant PS as PersonaService
  participant DB as Postgres
  C->>RT: DELETE /personas/ID
  RT->>PS: deletar(persona_id, user_id)
  PS->>DB: bloqueios_em_pesquisa_ativa
  alt persona em entrevista processando
    PS-->>C: 409 com personas_bloqueadas e entrevistas_ativas
  else livre
    PS->>DB: SELECT persona do dono
    alt nao encontrada
      PS-->>C: 404 PersonaNaoEncontrada
    else
      PS->>DB: DELETE respostas e status e DELETE persona
      PS->>DB: COMMIT
      RT-->>C: 200 status ok
    end
  end
```

---

### `pkg/adapters/http/routes/personas_gerar_stream.py`
> Segunda metade do fluxo gerar-direto por `EventSource` nativo: consome o ticket de uso único emitido em `POST /gerar-direto/ticket`, recupera o payload guardado no Redis e roda a mesma geração de `POST /gerar-direto`. Montado sem guard de usuário.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `stream_gerar_direto(ticket, request, svc, gen, llm)` | 29 | `GET /gerar-direto/stream?ticket=`. Valida o ticket e carrega `(user_id, tenant_id, jti, payload)`, chama `gen.gerar_direto_sse(...)` com o payload e devolve `sse_response` com escopo de uso (`correlation_id = jti`) e heartbeat. `TicketInvalido` → 401. | Redis (SET NX, GET, DEL) / LLM / DB / api-app | HTTP |

#### Cadeia de chamadas

- `GET /personas/gerar-direto/stream?ticket=…` → `stream_gerar_direto()` (routes/personas_gerar_stream.py:29)
  - `Depends(get_gerar_direto_stream_service)` (dependencies.py:69); `Depends(get_persona_generation_service)` (dependencies.py:109); `Depends(get_llm)` (dependencies.py:43; 422 se o provider não estiver configurado)
  - `GerarDiretoStreamService.validar_e_carregar()` (gerar_direto_stream_service.py:66)
    - `jwt.decode` HS256 → 401 se inválido ou sem `jti`/`sub`/`tenant`
    - Redis `SET sse_ticket_used:{jti} 1 NX EX ttl+5` (fail-open) → 401 se já usado
    - Redis `GET gerar_direto_payload:{jti}` → 401 se ausente → `DEL` do payload
  - `PersonaGenerationService.gerar_direto_sse()` (persona_generation.py:380) — mesma cadeia de `POST /personas/gerar-direto`
  - `stream_com_escopo_de_uso(..., correlation_id=jti)` (llm_usage_context.py:128) → `sse_response(..., request, heartbeat)` (sse.py:101)

#### Diagrama

```mermaid
sequenceDiagram
  autonumber
  participant C as Browser
  participant RT1 as routes/personas.py
  participant RT2 as routes/personas_gerar_stream.py
  participant GDS as GerarDiretoStreamService
  participant RD as Redis
  participant GEN as PersonaGenerationService
  participant LLM as Azure OpenAI
  participant DB as Postgres
  C->>RT1: POST /personas/gerar-direto/ticket com payload
  RT1->>GDS: emitir(user_id, tenant, payload)
  GDS->>RD: SET gerar_direto_payload jti EX ttl
  GDS-->>C: ticket e expires_in
  C->>RT2: GET /personas/gerar-direto/stream?ticket=T
  RT2->>GDS: validar_e_carregar(ticket)
  GDS->>RD: SET sse_ticket_used jti NX
  alt ticket invalido, reusado ou payload expirado
    GDS-->>C: 401 TicketInvalido
  else ok
    GDS->>RD: GET e DEL gerar_direto_payload
    RT2-->>C: 200 text/event-stream
    RT2->>GEN: gerar_direto_sse(payload)
    GEN->>LLM: perfis e sub etapas
    GEN-->>C: data tipo progresso
    GEN->>DB: INSERT personas
    GEN-->>C: data tipo concluido
  end
  Note over C,RT2: reconexao automatica do EventSource reusa o ticket e recebe 401, sem re disparo
```

---

### `pkg/adapters/http/routes/orquestracao.py`
> Disparo, status e SSE da geração assíncrona de personas (SQS → lambdas → Redis). O POST publica na fila e devolve o `job_id` com um ticket JWT **reutilizável** (sem uso único) para o SSE; o SSE faz polling do estado do job no Redis.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `solicitar_orquestracao(payload, user_id, svc, tickets)` | 40 | `POST /orquestracao` e `/orquestracao/` (202). 400 se `quantidade` fora de 1..20; publica o job na SQS e devolve `{job_id, ticket, expires_in}`. Falha de fila → 503 (`FilaNaoConfigurada`) ou 502 (`FalhaAoPublicar`), sem ticket. | SQS | HTTP |
| `consultar_status_orquestracao(job_id, user_id, svc)` | 71 | `GET /{job_id}/status`. Lê o meta e as personas do job no Redis; `RedisError` → 502; inexistente → 404. **Não confere se o job é do usuário.** | Redis | HTTP |
| `stream_orquestracao(job_id, ticket, request, tickets, svc, stream_svc)` | 86 | `GET /{job_id}/stream?ticket=`. Valida o ticket para este job (401/403), confere a existência do job **antes** de abrir o stream (404/502) e devolve `sse_response(stream_svc.stream(job_id), request, heartbeat)`. | Redis | HTTP |

#### Cadeias de chamadas

- `POST /personas/orquestracao` → `solicitar_orquestracao()` (routes/orquestracao.py:40)
  - `Depends(get_orquestracao_service)` (dependencies.py:131) → `OrquestracaoService(build_orchestration_queue(), RedisJobStore(get_redis_async_client()), get_uow)`; `build_orchestration_queue` (adapters/messaging/sqs_queue.py:102) → `boto3.client("sqs")`
  - `Depends(get_job_ticket_service)` (dependencies.py:143) → `JobTicketService(ticket_secret, ttl=orquestracao_ticket_ttl_seconds)`
  - `OrquestracaoService.solicitar()` (application/orquestracao_service.py:46) → `SQSOrchestrationQueue.enviar()` (sqs_queue.py:61) → `run_in_executor(send_message)` → SQS. URL vazia ou fila inexistente → `FilaNaoConfigurada` (503); outra falha → `FalhaAoPublicar` (502). **O `tenant_id` não vai no payload.**
  - `JobTicketService.emitir(user_id, job_id)` (application/job_ticket_service.py:34) → JWT HS256 com claim `job_id`
- `GET /personas/orquestracao/{job_id}/status` → `consultar_status_orquestracao()` (orquestracao.py:71)
  - `OrquestracaoService.status()` (orquestracao_service.py:72) → `RedisJobStore.buscar_status()` (adapters/messaging/redis_job_store.py:33) → `EXISTS persona_job:{id}:meta` + `HGETALL` do meta + `HGETALL persona_job:{id}:persona:{i}` para cada persona
- `GET /personas/orquestracao/{job_id}/stream?ticket=…` → `stream_orquestracao()` (orquestracao.py:86)
  - `Depends(get_orquestracao_stream_service)` (dependencies.py:151) → `OrquestracaoStreamService(RedisJobStore(...), poll_seconds=orquestracao_stream_poll_seconds)`
  - `JobTicketService.validar(ticket, job_id)` (job_ticket_service.py:47) → 401 (`TicketInvalido`) / 403 (`TicketDeOutroJob`)
  - `OrquestracaoService.status()` → 404/502 antes do stream
  - `OrquestracaoStreamService.stream()` (application/orquestracao_stream_service.py:72): laço de polling `buscar_status` → `erro` se o job sumiu (TTL) ou `status=erro`; quando a assinatura (`_assinatura`, :120) muda emite `_evento_progresso` (:141, via `calcular_progresso`); quando `_terminou` (:127) → `_evento_terminal` (:177, `tipo=concluido` + `falhas`) e encerra; `asyncio.sleep(poll)`
  - `sse_response(..., request, heartbeat=sse_heartbeat_interval_seconds)`

#### Diagrama

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/orquestracao.py
  participant OS as OrquestracaoService
  participant JT as JobTicketService
  participant Q as SQS
  participant L as Lambdas de geracao
  participant RD as Redis
  participant OSS as OrquestracaoStreamService
  participant RI as routes/interno.py
  participant DB as Postgres
  C->>RT: POST /personas/orquestracao com quantidade
  alt quantidade invalida
    RT-->>C: 400
  end
  RT->>OS: solicitar(...)
  OS->>Q: send_message com job_id
  alt fila sem URL ou inexistente
    Q-->>C: 503 FilaNaoConfigurada
  else falha de publicacao
    Q-->>C: 502 FalhaAoPublicar
  end
  RT->>JT: emitir(user_id, job_id)
  RT-->>C: 202 job_id, ticket, expires_in
  Q->>L: consome a mensagem
  L->>RD: HSET persona_job meta e personas
  C->>RT: GET /personas/orquestracao/JOB/stream?ticket=T
  RT->>JT: validar(ticket, job_id)
  alt ticket invalido
    JT-->>C: 401
  else ticket de outro job
    JT-->>C: 403
  end
  RT->>OS: status(job_id)
  OS->>RD: EXISTS e HGETALL
  alt job inexistente
    RT-->>C: 404
  end
  RT-->>C: 200 text/event-stream
  loop polling a cada poll_seconds
    OSS->>RD: buscar_status
    OSS-->>C: data tipo progresso quando muda
  end
  OSS-->>C: data tipo concluido com falhas
  L->>RI: POST /personas/interno/orquestracao/JOB/concluido com X-Internal-Token
  RI->>OS: persistir(job_id)
  OS->>RD: personas_concluidas
  OS->>DB: INSERT personas e COMMIT
  OS->>RD: HSET status persistido
  RI-->>L: 204
```

---

### `pkg/adapters/http/routes/interno.py`
> Rotas internas sem usuário, protegidas só por `X-Internal-Token`: o callback da lambda de orquestração que persiste as personas geradas, e os contadores do publicador de consumo LLM.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `concluir_orquestracao(job_id, svc)` | 25 | `POST /interno/orquestracao/{job_id}/concluido` (204). Chama `svc.persistir(job_id)`; **qualquer** exceção vira 502 `Falha ao persistir personas geradas`. | Redis / DB | Lambda de orquestração (HTTP) |
| `stats_llm_usage()` | 40 | `GET /interno/llm-usage/stats`. Devolve `estatisticas()` do singleton `ApiAppUsageClient` (contadores do processo; fica fora de `/health` de propósito). | nenhum (memória) | operador (HTTP) |

#### Cadeias de chamadas

- `POST /personas/interno/orquestracao/{job_id}/concluido` → `concluir_orquestracao()` (routes/interno.py:25)
  - `dependencies=[Depends(verify_internal_token)]` (auth.py:144) → 401
  - `Depends(get_orquestracao_service)` (dependencies.py:131)
  - `OrquestracaoService.persistir()` (orquestracao_service.py:75)
    - `RedisJobStore.buscar_status` (redis_job_store.py:33); `status == persistido` → retorna 0 (idempotente)
    - `RedisJobStore.personas_concluidas` (redis_job_store.py:46) → `dados_completos` (JSON) das personas `concluido`
    - `uow_factory()` → para cada uma `personas.inserir(Persona(..., grupo/grupo_id/user_id via _ou_nulo))` (repositories.py:139) → `_tenant_efetivo` (repositories.py:114) → sem `tenant_id` na persona, resolve `tenant_do_dono` (adapters/persistence/tenant_resolution.py) em `public.users` → INSERT; `commit`
    - `RedisJobStore.marcar_persistido` (redis_job_store.py:59) → `HSET ... status persistido`
- `GET /personas/interno/llm-usage/stats` → `stats_llm_usage()` (interno.py:40)
  - `verify_internal_token` → `get_usage_client(get_settings().api_app_internal_url)` (adapters/usage/api_app_usage_client.py:348) → `ApiAppUsageClient.estatisticas()` (api_app_usage_client.py:162)

(O sequence diagram do callback está no diagrama de `orquestracao.py`.)

---

### `pkg/adapters/http/routes/questionarios.py`
> Gera o roteiro qualitativo (questionário) via LLM, de forma efêmera (nada é persistido). Sem foco reconhecido gera o roteiro genérico (1 chamada `structured`); com foco (`percepcao_marca`, `proposta_valor`, `comportamento_consumo`, `exploracao_livre`) roda o processo de validação (1 chamada) ou exploratório (3 chamadas encadeadas), enriquecido com os dados do grupo.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_correlation_id(pesquisa_id) -> str` | 37 | Usa o `pesquisa_id` normalizado se for UUID; senão gera `uuid4()`. Nunca levanta e **não consulta o Redis** (RN-006). | nenhum | `gerar_questionario` |
| `_dados_do_grupo(payload, tenant_id, grupos) -> DadosDoGrupo` | 58 | Sem `grupo_id` → `DadosDoGrupo(nome=grupo_nome)`. Com `grupo_id`, só então monta o `GrupoService` (fábrica) e chama `dados_para_roteiro`; qualquer exceção → loga e devolve só o nome. | DB | `gerar_questionario` |
| `gerar_questionario(payload, user_id, tenant_id, svc, grupos, llm)` | 78 | `POST /questionarios/gerar` (`RoteiroGeradoOut`). Abre `generation_usage_scope(tenant, user, correlation_id)`; `obter_foco(payload.foco)` decide entre `svc.gerar(...)` e `_dados_do_grupo` + `svc.gerar_por_foco(...)`. Qualquer exceção dentro do bloco → 502 `Falha ao gerar questionário: <erro>`. | LLM / DB / api-app | HTTP |

#### Cadeia de chamadas

- `POST /personas/questionarios/gerar` → `gerar_questionario()` (routes/questionarios.py:78)
  - `Depends(get_questionario_service)` (dependencies.py:123) → `QuestionarioService()`
  - `Depends(get_grupo_service_factory)` (dependencies.py:96) → devolve a função `get_grupo_service` (montagem preguiçosa)
  - `Depends(get_llm)` — 422 se o provider não estiver configurado (fora do `try`, então **não** vira 502)
  - `_correlation_id()` (questionarios.py:37); `obter_foco()` (application/questionario_focos.py:196)
  - sem foco: `QuestionarioService.gerar()` (application/questionario_service.py:83) → `llm.structured(messages, RoteiroEstruturadoInput)` sob `OP_QUALI_QUESTIONNAIRE` → Azure OpenAI → api-app usage
  - com foco:
    - `_dados_do_grupo()` (questionarios.py:58) → `get_grupo_service()` (dependencies.py:92) → `GrupoService.dados_para_roteiro()` (grupo_service.py:32) → `grupos.obter_do_tenant` (repositories.py:326) → SELECT `grupos_persona`
    - `QuestionarioService.gerar_por_foco()` (questionario_service.py:100): `validacao` → 1 × `llm.structured(GuiaValidacao)`; exploratório → `structured(PerguntasPesquisa)` → `structured(TopicosChave)` → `structured(GuiaExploratorio)` (prompts em application/questionario_prompts.py)

#### Diagrama

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RT as routes/questionarios.py
  participant QS as QuestionarioService
  participant GS as GrupoService
  participant DB as Postgres
  participant LLM as Azure OpenAI
  participant APP as api-app usage
  C->>RT: POST /personas/questionarios/gerar
  RT->>RT: _correlation_id e obter_foco
  alt sem foco reconhecido
    RT->>QS: gerar(objetivo, grupo_nome, contexto)
    QS->>LLM: structured RoteiroEstruturadoInput
  else foco reconhecido
    opt grupo_id informado
      RT->>GS: dados_para_roteiro(grupo_id, tenant)
      GS->>DB: SELECT grupos_persona do tenant
    end
    RT->>QS: gerar_por_foco(objetivo, foco, grupo)
    alt processo validacao
      QS->>LLM: structured GuiaValidacao
    else exploratorio
      QS->>LLM: structured PerguntasPesquisa
      QS->>LLM: structured TopicosChave
      QS->>LLM: structured GuiaExploratorio
    end
  end
  LLM-->>QS: resposta
  QS->>APP: POST /internal/llm-usage com correlation_id
  alt excecao no bloco
    RT-->>C: 502 Falha ao gerar questionario
  else ok
    RT-->>C: 200 RoteiroGeradoOut
  end
```

---

### `pkg/adapters/http/routes/pesquisas.py`
> Abre e descarta a sessão de setup da pesquisa qualitativa: o servidor cunha o `pesquisa_id` (que depois vira PK de `personas.entrevistas` e `correlation_id` do custo LLM) e o registra no Redis para o tenant. Nenhuma das duas rotas falha por causa do Redis.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `abrir_pesquisa_setup(body, user_id, tenant_id, store)` | 36 | `POST /pesquisas/setup`. Cunha `uuid4`, `store.registrar(id, tenant)` (falha só loga) e devolve `PesquisaSetupResponse(pesquisa_id)`. | Redis (SET EX) | HTTP |
| `descartar_pesquisa_setup(pesquisa_id, user_id, tenant_id, store)` | 60 | `DELETE /pesquisas/setup/{id}` (204). `store.descartar(id, tenant)`: apaga só se a chave ainda vale o tenant cru (setup não adotado); senão no-op. | Redis (EVAL Lua) | HTTP |

#### Cadeias de chamadas

- `POST /personas/pesquisas/setup` → `abrir_pesquisa_setup()` (routes/pesquisas.py:36)
  - `Depends(get_pesquisa_setup_store)` (dependencies.py:80) → `PesquisaSetupStore(get_redis_async_client(), ttl_seconds=pesquisa_setup_ttl_seconds)`
  - `PesquisaSetupStore.registrar()` (pesquisa_setup_store.py:66) → Redis `SET pesquisa_setup:{id} <tenant> EX ttl`
- `DELETE /personas/pesquisas/setup/{pesquisa_id}` → `descartar_pesquisa_setup()` (pesquisas.py:60)
  - `PesquisaSetupStore.descartar()` (pesquisa_setup_store.py:113) → Redis `EVAL _LUA_DESCARTAR` (GET == tenant → DEL)

#### Diagrama — ciclo de vida da chave de setup

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant RP as routes/pesquisas.py
  participant RQ as routes/questionarios.py
  participant RE as routes/entrevistas.py
  participant ST as PesquisaSetupStore
  participant RD as Redis
  C->>RP: POST /personas/pesquisas/setup
  RP->>ST: registrar(id, tenant)
  ST->>RD: SET pesquisa_setup id tenant EX ttl
  RP-->>C: pesquisa_id
  C->>RQ: POST /personas/questionarios/gerar com pesquisa_id
  Note over RQ: usa o id so como correlation_id, sem Redis
  alt usuario abandona a review
    C->>RP: DELETE /personas/pesquisas/setup/ID
    RP->>ST: descartar(id, tenant)
    ST->>RD: EVAL DEL se valor igual ao tenant
    RP-->>C: 204
  else usuario inicia a pesquisa
    C->>RE: POST /personas/entrevistas/v2/gerar com pesquisa_id
    RE->>ST: adotar(id, tenant)
    ST->>RD: EVAL CAS tenant para adotado
    Note over RE: perdeu o CAS ou chave ausente vira uuid4
    RE-->>C: SSE ate o resultado
    RE->>ST: encerrar(id) no finally
    ST->>RD: DEL pesquisa_setup id
  end
```

---

### `pkg/adapters/http/routes/settings.py`
> Configurações de LLM governadas pela UI (`temperature`, `max_tokens`, `top_p`, persistidas em `personas.settings`) e listagem de providers e modelos. Provider e modelo vêm das settings do servidor (Secret Manager). O router inteiro exige `get_current_user` (`APIRouter(dependencies=[...])`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_settings(svc)` | 46 | `GET /settings`. Devolve provider/model do servidor, os parâmetros salvos (defaults `0.8`/`4096`/`1.0`) e `provider_status`. | DB | HTTP |
| `save_settings(payload, svc)` | 51 | `POST /settings`. Salva os 3 parâmetros; `None` (provider efetivo sem credencial) → 422. | DB | HTTP |
| `list_providers()` | 66 | `GET /settings/providers`. Lista estática `_PROVIDERS_STATIC` (openai, azure) com modelos de fallback. | nenhum | HTTP |
| `list_provider_models(provider_id)` | 71 | `GET /settings/providers/{id}/models`. `openai` → `_fetch_openai_models()`; `azure` → fallback estático; outro → 404. | HTTP externo (OpenAI) | HTTP |
| `_fetch_openai_models()` | 79 | Sem `openai_api_key` → fallback. Senão `GET https://api.openai.com/v1/models` (timeout 10 s), filtra ids `gpt-*` e ordena; qualquer erro → fallback com `reason`. | HTTP externo | `list_provider_models` |

#### Cadeias de chamadas

- `GET /personas/settings` → `get_settings()` (routes/settings.py:46)
  - router: `Depends(get_current_user)` (auth.py:45)
  - `Depends(get_settings_service)` (dependencies.py:127) → `SettingsService(get_uow(), get_settings())`
  - `SettingsService.get_settings()` (application/settings_service.py:31) → 3 × `SQLAlchemySettingRepository.get` (repositories.py:1191) → `session.get(SettingORM, key)` em `personas.settings` → `_provider_status()` (settings_service.py:24)
- `POST /personas/settings` → `save_settings()` (settings.py:51)
  - `SettingsService.save_settings()` (settings_service.py:49) → `_provider_status()`; não configurado → `None` → 422 → 3 × `SQLAlchemySettingRepository.set` (repositories.py:1195) → `session.merge` (UPSERT); `commit`
- `GET /personas/settings/providers` → `list_providers()` (settings.py:66) → constante
- `GET /personas/settings/providers/{provider_id}/models` → `list_provider_models()` (settings.py:71) → `_fetch_openai_models()` (settings.py:79) → `httpx.AsyncClient.get(api.openai.com/v1/models)`

Fluxo trivial (leitura/escrita de 3 chaves); sem diagrama dedicado.

---

### `pkg/adapters/http/routes/health.py`
> Liveness e readiness. Montado duas vezes: na raiz (`/health`, health-check do target group do ALB) e sob `/personas` (readiness agregado do gateway em `/personas/health/ready`). Sem autenticação.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_now_iso() -> str` | 24 | Timestamp UTC em ISO-8601. | nenhum | `health`, `_readiness` |
| `health() -> HealthStatus` | 29 | `GET /health`. Sempre 200 `{service: api-personas, status: ok, timestamp}`; não checa dependências. | nenhum | ALB / gateway |
| `_readiness() -> tuple[ReadinessStatus, int]` | 34 | `async with get_session()` (adapters/persistence/database.py:82) + `SELECT 1`; qualquer exceção → `down`/503. | DB | `health_ready` |
| `health_ready()` | 53 | `GET /health/ready`. 200 com o payload, ou `JSONResponse` 503 com `model_dump()`. | DB | gateway |
| `health_db()` | 61 | `GET /health/db`. Alias que chama `health_ready()`. | DB | HTTP |

#### Cadeias de chamadas

- `GET /health` e `GET /personas/health` → `health()` (routes/health.py:29) → `_now_iso()`
- `GET /health/ready` e `GET /personas/health/ready` → `health_ready()` (health.py:53) → `_readiness()` (health.py:34) → `get_session()` (database.py:82; engine `lru_cache` em `get_engine`, database.py:72) → `SELECT 1` no Postgres
- `GET /health/db` e `GET /personas/health/db` → `health_db()` (health.py:61) → `health_ready()`

Fluxo trivial; sem diagrama dedicado.

---

### Achados relevantes (camada de rotas)

1. **`GET /personas/grupos/{grupo_id}/personas` não tem dependência de identidade** (`grupos.py:95`) e `SQLAlchemyPersonaRepository.por_grupo` (`repositories.py:95`) filtra só por `grupo_id`: quem conhece o id lê as personas (com `dados`) de um grupo de **outro tenant**. Todas as outras rotas de grupos são escopadas por tenant.
2. **`GET /personas/orquestracao/{job_id}/status`** exige usuário, mas não confere se o job é dele (`orquestracao.py:71`). Já o stream é protegido pelo ticket com claim `job_id`.
3. **O escopo de autorização das entrevistas é misto:** `progresso`, `resultados-por-persona`, `pdf` e `sintetizar` são por **dono** (`user_id`); `resultados`, `GET`, `PUT`, `DELETE` e a listagem são por **tenant**. Um colega do tenant vê e edita a pesquisa, mas recebe 404 no PDF, no progresso e na síntese.
4. **`PersonaGenerationService` força `llm.model = 'gpt-5.4'`** (`persona_generation.py:121` e `:387`), ignorando `LLM_MODEL`/deployment das settings em `/gerar`, `/gerar-direto`, `/gerar-direto/stream` e `/confirmar-preview`. Como `get_llm` cria um cliente por requisição, o efeito fica restrito à requisição.
5. **SSE sem heartbeat nem detecção de desconexão:** `POST /personas/gerar`, `/confirmar-preview`, `/entrevistas/v2/iniciar`, `/v2/gerar` e `/{id}/sintetizar` chamam `sse_response` sem `request` e sem `heartbeat`. Atrás de ALB/gateway com timeout de ociosidade, uma chamada LLM longa pode derrubar o stream (ver a memória "SSE cai após ~2min").
6. **`/confirmar-preview` sem preview** levanta `PayloadVazio` dentro do gerador: o cliente recebe 200 e um evento `{"tipo":"erro"}`, não o 400 mapeado.
7. **Inconsistência de chave nos eventos SSE:** os streams de entrevista e síntese usam `type`/`detail` (`error`, `progress`, `done`), mas a conversão genérica de exceção do `sse._wrap` emite `{"tipo":"erro","mensagem"}`. Personas e orquestração usam `tipo`/`mensagem`.
8. **`PUT /personas/entrevistas/{id}`** faz `json.loads(payload.roteiro)` sem tratamento (`entrevistas.py:308`): JSON inválido vira 500.
9. **Orquestração assíncrona não propaga o tenant:** o payload SQS (`orquestracao_service.py:58`) não leva `tenant_id`, e `persistir` depende de `tenant_do_dono` em `public.users`. Para usuário MJV operando num cliente selecionado, as personas caem no tenant de origem do usuário, não no cliente.
10. **`interno.concluir_orquestracao`** converte qualquer exceção em 502 genérico (`interno.py:31`), inclusive `TenantNaoResolvido`, sem log no handler (o log fica só com o que o serviço emitir). Fora do escopo das rotas: `dependencies.get_settings_dep` (`dependencies.py:35`) não tem chamador.

---

<a id="parte-2"></a>

## Parte 2 — Aplicação: entrevistas, síntese, questionários e utilitários

Arquivos em `pkg/application/` (commit `e73c36ef`, branch `develop`). Instâncias dos serviços são montadas em `pkg/dependencies.py` (`get_entrevista_service`, `SinteseService(get_uow)`, `QuestionarioService()`, `SettingsService(get_uow(), get_settings())`, `PreviewService(get_uow())`, `JobTicketService(...)`) e consumidas pelas rotas em `pkg/adapters/http/routes/`.

### `pkg/application/entrevista_service.py`
> Processamento de entrevistas (fluxos v1 texto livre e v2 roteiro estruturado com SSE), agregação de resultados/amostra para a tela /research e CRUD. Port async do `services/entrevista.py` legado: threads trocadas por `asyncio.Semaphore` + `asyncio.Queue`; cada worker usa sua própria sessão via `uow_factory`. Depende de `application.roteiro`, `application.geracao.make_camada`, `domain` (`Entrevista`, `Persona`, erros `EntrevistaNaoEncontrada`/`PayloadVazio`/`RoteiroVazio`, `STATUS_*`), `domain.persona_dados` (atributos para o front, `safe_json_load`), `llm_usage_context` (`OP_QUALI_INTERVIEW_PERSONA`), ports `LLMClient`/`UnitOfWork`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sse(data) -> str` | 67 | Serializa um dict como frame SSE `data: {json}\n\n` (`ensure_ascii=False`). | nenhum | `EntrevistaService.iniciar_entrevista_v2_stream` |
| `_timed(label, coro)` | 76 | Aguarda a corrotina e loga o tempo em ms no logger `personas_sinteticas_quali.perf`. Marcado no código como TEMPORÁRIO (instrumentação de lentidão do /resultados). | log | `_agregar_resultados`, `_agregar_resultados_v2` |

Constante: `MSG_ENTREVISTA_NAO_ENCONTRADA = "Entrevista não encontrada"` — mensagem única para não distinguir "não existe" de "não é do seu tenant" (evita enumeração).

#### Classe `EntrevistaService`
Caso de uso central de entrevistas: dispara as personas contra o LLM, persiste respostas e monta os payloads de resultados com shape idêntico ao legado (o front depende dele).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow, uow_factory, *, max_workers)` | 84 | Guarda `uow` compartilhado (leituras/escritas sequenciais) e `uow_factory` (sessões por worker). `max_workers` inválido (<=0/None) vira 10. | nenhum | `dependencies.py:get_entrevista_service` |
| `_persistir_prompt_simulacao(persona_id, persona_dados, prompt_simulacao)` | 98 | Grava o prompt de simulação no JSON da persona via `personas.atualizar_calibracao`. Qualquer exceção é engolida (cache de conveniência). | DB (sessão própria, commit) | `_sincronizar_prompt_da_coluna`, `_reconstruir_prompt_da_calibracao` |
| `_sincronizar_prompt_da_coluna(persona_id, persona_dados, prompt_simulacao)` | 111 | Se o prompt é string não vazia e difere do que está no JSON, copia para `persona_dados` em memória e persiste. | DB (indireto) | `_resolver_prompt_simulacao` |
| `_reconstruir_prompt_da_calibracao(persona_id, persona_dados, camada) -> str \| None` | 122 | Sem prompt mas com `calibracao` (ou legado `fase2`) e `perfil_basico`, chama `camada.gerar_prompt_simulacao` (sem LLM) e persiste. Devolve o prompt mesmo se a escrita falhar; `None` se não der para reconstruir. | DB (indireto) | `_resolver_prompt_simulacao` |
| `_resolver_prompt_simulacao(persona, persona_dados, camada) -> str \| None` | 151 | Prioridade: coluna `persona.prompt_simulacao` → JSON → reconstrução pela calibração. | DB (indireto) | `_processar_uma_persona` |
| `_montar_mensagens(prompt_simulacao, persona_dados, perguntas) -> list[dict]` (static) | 161 | Prompt calibrado (>100 chars) vira a system message e o user leva as "regras de realismo" + perguntas `[bloco] pergunta`; senão usa system genérico + `roteiro.montar_prompt_persona`. | nenhum | `_processar_uma_persona` |
| `_parsear_respostas(raw, perguntas) -> list[dict]` (static) | 204 | Extrai o primeiro `[...]` da resposta via regex e faz `json.loads`; sem array, a resposta crua vira a resposta de todas as perguntas. JSON inválido levanta exceção (tratada pelo chamador). | nenhum | `_processar_uma_persona` |
| `_registrar_erro_persona(entrevista_id, persona_id, erro)` | 215 | Marca status da persona como `erro` com a mensagem; falha de banco é engolida. | DB (sessão própria, commit) | `_processar_uma_persona` |
| `_processar_uma_persona(persona, entrevista_id, perguntas, is_reasoning, llm, camada) -> dict` | 227 | Cria status da persona, resolve o prompt, chama `llm.chat` (temperature 0.8 ou `None` se modelo de raciocínio, `max_tokens=8000`, escopo `OP_QUALI_INTERVIEW_PERSONA`), parseia e grava respostas + incrementa `processadas` + status `concluido`. Em erro registra `erro`. Retorna `{persona_id, ok, error}`. | DB (2–3 sessões próprias), LLM | `_processar_personas._run`, `_iniciar_entrevista_v2_events._run` |
| `_persona_info_from_dados(persona_dados_str) -> dict` (static) | 271 | Decodifica o JSON da persona e extrai `genero/idade/ocupacao/cidade/bairro/classe/escolaridade` de `demografia` (ou `identidade_completa.identity_core.demographics`) com fallback em `perfil_basico`. Erro → `{}`. | nenhum | `_agrupar_respostas_por_persona`, `_agregar_resultados`, `_chips_demograficos` |
| `_agregar_amostra(respostas_rows) -> dict` | 296 | Monta `{total, attributes[]}`: chips demográficos marcadores + chips comportamentais/contextuais com distribuição `Tag (X%)`. Sem personas → `{total: 0, attributes: []}`. | nenhum | `resultados_entrevista` |
| `_respostas_com_dados_da_persona(data) -> list[dict]` (static) | 321 | Recasa respostas e personas que a função SQL `f_resultado_entrevista` devolve separadas, anexando `persona_dados` a cada linha. | nenhum | `_agregar_resultados_v2` |
| `_agrupar_respostas_por_persona(respostas_rows) -> dict` | 342 | `persona_id` → ficha (`nome`, `info`, atributos comportamentais/demográficos/firmográficos para o front, `respostas[]`), mantendo a ordem de chegada. | nenhum | `_agregar_resultados_v2` |
| `_personas_unicas(respostas_rows) -> dict` (static) | 369 | `persona_id` → dados decodificados (primeira ocorrência); JSON inválido vira `{}`. | nenhum | `_agregar_amostra` |
| `_chips_demograficos(seen) -> list[dict]` | 403 | Um chip marcador (`value=""`, `category=demographic`) para `sexo`/`idade`/`escolaridade` se presente em alguma persona. Usa `_DIMENSOES_DEMOGRAFICAS` (idade aceita 0; os outros exigem truthy). | nenhum | `_agregar_amostra` |
| `_atributos_mapeaveis(cat)` (static, gerador) | 429 | Emite `(id, categoria_front, rótulo)` dos atributos de categoria `comportamentais`→`behavioral` ou `contextuais`→`contextual` (`_MAPA_CATEGORIAS`). | nenhum | `_definicoes_de_atributos` |
| `_definicoes_de_atributos(seen) -> (dict, dict)` (static) | 444 | Lê `perfil_basico.atributos_definidos.categorias` da primeira persona que tiver e devolve (id→categoria, id→rótulo). | nenhum | `_agregar_amostra` |
| `_distribuicao_de_tags(seen, attr_category) -> dict` (static) | 466 | Conta, por atributo com categoria definida, quantas personas têm cada valor em `perfil_basico.atributos_comportamentais`. | nenhum | `_agregar_amostra` |
| `_chip_de_distribuicao(attr_id, dist, total, attr_category, attr_label) -> dict` (static) | 486 | Chip `type=list`, `source=ai`, valor `"Tag1 (60%), Tag2 (40%)"` em frequência decrescente (percentuais arredondados um a um). | nenhum | `_agregar_amostra` |
| `iniciar_entrevista(texto, nome, persona_ids, user_id, tenant_id=None, *, llm, entrevista_id=None) -> dict` | 512 | Fluxo v1: valida texto (`PayloadVazio`), `roteiro.parse_roteiro` (`RoteiroVazio` se vazio), normaliza `persona_ids` (CSV ou lista), cria a `Entrevista` `pendente` e processa as personas INLINE (aguardado). Retorna `{entrevista_id, perguntas_encontradas, blocos}`. | DB, LLM | `routes/entrevistas.py:iniciar_entrevista` (POST `/entrevistas/iniciar`) |
| `_processar_personas(entrevista_id, perguntas, selected_ids, user_id, llm) -> int` | 562 | Lê personas do usuário (`para_entrevista`), marca `processando`, roda `_processar_uma_persona` em paralelo limitado por semáforo (`min(max_workers, total)`) com `asyncio.gather`, marca `concluido` com `processadas=ok_count`. Sem personas: conclui com 0. | DB, LLM | `iniciar_entrevista` |
| `_iniciar_entrevista_v2_events(perguntas, nome, persona_ids, user_id, tenant_id=None, *, llm, objetivo="", entrevista_id=None)` (async gen de dict) | 605 | Fluxo v2: cria a entrevista (com `objetivo`), lê personas, emite `iniciada` (blocos em ordem), sem personas emite `error`. Senão marca `processando`, cria tasks por persona que publicam numa `Queue`; o consumidor emite `progress` por conclusão e, ao fim, `done {total, processadas}` após marcar `concluido`. | DB, LLM | `iniciar_entrevista_v2_stream`, `SinteseService.gerar_entrevista_stream` |
| `iniciar_entrevista_v2_stream(perguntas, nome, persona_ids, user_id, tenant_id=None, *, llm, entrevista_id=None)` (async gen de str) | 696 | Envolve `_iniciar_entrevista_v2_events` em frames SSE. Não repassa `objetivo` (fica `""`). A validação do questionário ocorre antes, no handler (422). | DB, LLM | `routes/entrevistas.py:iniciar_entrevista_v2` (POST `/entrevistas/v2/iniciar`) |
| `entrevista_existe(entrevista_id) -> bool` | 717 | Verifica se a PK já está ocupada (condição da adoção do `pesquisa_id`, RN-008), evitando 500 por violação de PK. | DB | `routes/entrevistas.py:_motivo_de_rejeicao` |
| `progresso_entrevista(entrevista_id, user_id) -> dict` | 728 | Lê o progresso pelo repo (escopo user); vazio → `EntrevistaNaoEncontrada`. | DB | GET `/entrevistas/{id}/progresso` |
| `_ordenar_blocos_por_roteiro(blocos_db, roteiro_val) -> list` (static) | 737 | Ordena blocos pela sequência do roteiro salvo (aceita string JSON ou lista); blocos fora do roteiro vão ao fim; roteiro inválido mantém a ordem recebida. | nenhum | `_agregar_resultados`, `_agregar_resultados_v2` |
| `_agregar_resultados(entrevista_id) -> dict` | 767 | Caminho "v1" de agregação: 5 leituras paralelas (entrevista, respostas por persona, sínteses+citações, sínteses por pergunta, síntese geral), cada uma em sessão própria; deriva stats/blocos e agrupa personas (lógica inline idêntica a `_agrupar_respostas_por_persona`). Sem linha → `EntrevistaNaoEncontrada`. Não autoriza. | DB (5 sessões), log perf | `resultados_por_persona` |
| `_fetch_row`, `_fetch_respostas`, `_fetch_sinteses_citacoes`, `_fetch_sinteses_perguntas`, `_fetch_sintese_geral` (aninhadas) | 779–797 | Cada uma abre uma sessão própria e faz uma leitura do repo correspondente. | DB | `_agregar_resultados` |
| `_agregar_resultados_v2(entrevista_id) -> dict` | 864 | Mesmo dict de saída de `_agregar_resultados`, mas com 1 round-trip à função SQL `personas.f_resultado_entrevista`; reconstrói `Entrevista`, sínteses, citações (lista ou `[]`), síntese geral, stats e personas. `None` → `EntrevistaNaoEncontrada`. Não autoriza. | DB, log perf | `resultados_entrevista` |
| `_fetch_resultado_agregado(entrevista_id) -> dict \| None` | 934 | Chama `entrevistas.resultado_agregado` em sessão própria. | DB | `_agregar_resultados_v2` |
| `resultados_entrevista(entrevista_id, tenant_id) -> dict` | 938 | Agrega via v2, autoriza por `row.tenant_id == tenant_id` (senão 404), calcula a amostra e devolve `{nome, stats, blocos, sintese, sintese_perguntas, citacoes_por_bloco, sintese_geral, personas, amostra}`. Loga tempos. | DB, log perf | GET `/entrevistas/{id}/resultados`; `SinteseService._fase_resultado` |
| `resultados_por_persona(entrevista_id, user_id) -> dict` | 971 | Autoriza por posse do usuário (`obter`), agrega pelo caminho v1 e devolve `{nome, status, criado_em, stats, blocos, sintese, sintese_perguntas, personas}`. | DB | GET `/entrevistas/{id}/resultados-por-persona` |
| `excluir_entrevista(entrevista_id, tenant_id) -> dict` | 989 | Soft delete escopado por tenant; falso → `EntrevistaNaoEncontrada`. | DB (commit) | DELETE `/entrevistas/{id}` |
| `obter_entrevista_para_edicao(entrevista_id, tenant_id) -> dict` | 997 | Lê a entrevista por tenant + grupos associados; devolve campos de edição incluindo `objetivo` e o primeiro grupo. | DB | GET `/entrevistas/{id}` |
| `atualizar_entrevista(entrevista_id, tenant_id, *, nome=None, roteiro=None) -> dict` | 1011 | Exige ao menos um campo (`PayloadVazio`); atualiza por tenant (`None` → 404) e devolve a entrevista + primeiro grupo (sem `objetivo`). | DB (commit) | PUT `/entrevistas/{id}` |
| `listar_entrevistas(tenant_id) -> list[dict]` | 1036 | Lista entrevistas do tenant com `id, nome, status, criado_em, total_personas, processadas`. | DB | GET `/entrevistas` |
| `dados_para_pdf(entrevista_id, user_id)` | 1048 | Autoriza por posse e devolve a tupla `(row, respostas, sinteses, sinteses_perguntas)` do repo para o adapter de PDF. | DB | GET `/entrevistas/{id}/pdf` |

Atributos de classe: `_DIMENSOES_DEMOGRAFICAS` (tuplas id/rótulo/predicado de presença), `_MAPA_CATEGORIAS` (`comportamentais→behavioral`, `contextuais→contextual`).

### `pkg/application/sintese_service.py`
> Síntese das entrevistas via LLM (por bloco, por pergunta e executiva/geral) e o stream SSE único "gerar entrevista" (geração 0–60% → síntese 60–90% → síntese geral 90–99% → resultado). Usa `LLMClient.structured` com `SinteseBlocoOut`/`SinteseGeralOut` e `LLMClient.chat`; sessões curtas via `uow_factory` para não segurar conexão durante chamadas LLM lentas. Depende de `llm_usage_context` (`OP_QUALI_SYNTHESIS_*`) e `sintese_schemas`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sse(data) -> str` | 26 | Frame SSE `data: {json}\n\n`. | nenhum | vários métodos de `SinteseService` |
| `_pct_geracao(p) -> int` | 34 | Reescala o pct da geração para a faixa 0–60. | nenhum | `_evento_geracao` |
| `_pct_sintese(p) -> int` | 38 | Reescala para 60–90. | nenhum | `_fase_sintese` |
| `_pct_sg(p) -> int` | 42 | Reescala para 90–99. | nenhum | `_fase_sintese_geral` |

Constante: `_SYSTEM_SINTESE` (system prompt de analista qualitativo).

#### Classe `SinteseService`
Gera e persiste sínteses e orquestra o stream unificado de criação de entrevista.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow_factory)` | 47 | Guarda a fábrica de UoW. | nenhum | `dependencies.py` |
| `_coletar_bloco_data(u, entrevista_id) -> (list, int)` (static) | 51 | Numa única sessão, lê blocos e respostas por bloco, agrupa respostas por pergunta e calcula `total_steps = Σ(1 + nº perguntas únicas)`. | DB | `_sintetizar_events` |
| `_progresso(step, current, total, **extra) -> dict` (static) | 68 | Monta evento `progress` com `pct` (0 se `total=0`). | nenhum | `_sintetizar_events` |
| `_prompt_bloco(bloco, respostas_rows) -> str` (static) | 76 | Prompt de síntese do bloco (3–5 frases + até 3 destaques verbatim com `persona_id` entre colchetes). | nenhum | `_sintetizar_bloco` |
| `_filtrar_destaques(destaques, personas_validas) -> list \| None` (static) | 107 | Descarta destaques com `persona_id` inventado ou repetido, limita a 3; lista vazia vira `None` (front oculta a seção). | nenhum | `_sintetizar_bloco` |
| `_sintetizar_bloco(llm, bloco, respostas_rows) -> (str, list \| None)` | 121 | `llm.structured(..., SinteseBlocoOut)` no escopo `OP_QUALI_SYNTHESIS_BLOCK`; em exceção devolve `("Erro ao gerar síntese: ...", None)` (o texto de erro é persistido como síntese). | LLM | `_sintetizar_events` |
| `_sintetizar_pergunta(llm, pergunta, respostas) -> str` (static) | 137 | `llm.chat` (`max_tokens=500`, escopo `OP_QUALI_SYNTHESIS_QUESTION`) com resumo de 2–3 frases; exceção vira `"Erro: ..."`. | LLM | `_sintetizar_events` |
| `_sintetizar_events(entrevista_id, user_id, *, llm)` (async gen de dict) | 158 | Autoriza por posse (`obter`, senão evento `error`), coleta blocos e, para cada bloco, emite `progress`, sintetiza, salva (`salvar_sintese` com citações); depois cada pergunta: `progress`, sintetiza, `salvar_sintese_pergunta`. Termina com `done {sinteses, sinteses_perguntas}`. | DB (sessão por gravação), LLM | `sintetizar_entrevista_stream`, `_fase_sintese` |
| `sintetizar_entrevista_stream(entrevista_id, user_id, *, llm)` (async gen de str) | 194 | SSE de `_sintetizar_events`. | DB, LLM | POST `/entrevistas/{id}/sintetizar` |
| `gerar_sintese_geral(entrevista_id, user_id, objetivo, *, llm) -> dict` | 200 | Lê sínteses de bloco/pergunta e personas; sem sínteses de bloco devolve `{}` sem persistir. Senão chama `llm.structured(..., SinteseGeralOut)` (escopo `OP_QUALI_SYNTHESIS_OVERALL`), anula `citacao_destaque` com `persona_id` fora da lista, persiste com `salvar_sintese_geral` e devolve o dict (`exclude_none`). Exceção do LLM propaga. | DB, LLM | `_fase_sintese_geral` |
| `_evento_geracao(ev) -> (str \| None, bool)` (static) | 281 | Traduz evento da geração: `iniciada` passa; `progress` ganha `fase=geracao` e pct reescalado; `error` passa e encerra; `done` é suprimido (o fim real é dado pela fase de síntese). | nenhum | `gerar_entrevista_stream` |
| `_fase_sintese(entrevista_id, user_id, *, llm)` (async gen de str) | 298 | Repassa `progress` (fase `sintese`, pct 60–90) e `error` (para o laço); suprime `done`; exceção vira `error`. | DB, LLM | `gerar_entrevista_stream` |
| `_fase_sintese_geral(entrevista_id, user_id, objetivo, *, llm)` (async gen de str) | 312 | Emite pct 90, chama `gerar_sintese_geral`, emite pct 99; exceção vira `error` (fase `sintese_geral`). | DB, LLM | `gerar_entrevista_stream` |
| `_fase_resultado(entrevista_service, entrevista_id, tenant_id)` (static, async gen) | 323 | Chama `entrevista_service.resultados_entrevista` e emite `{type: resultado, ...}`; exceção vira `error` (fase `resultado`). | DB | `gerar_entrevista_stream` |
| `gerar_entrevista_stream(entrevista_service, perguntas, nome, persona_ids, objetivo, user_id, tenant_id=None, *, llm, entrevista_id=None)` (async gen de str) | 332 | Stream único: consome `entrevista_service._iniciar_entrevista_v2_events` (captura o `entrevista_id` do `iniciada`), encerra em erro, e em sequência executa `_fase_sintese`, `_fase_sintese_geral`, `_fase_resultado`. Sem `entrevista_id` capturado emite erro. | DB, LLM | POST `/entrevistas/v2/gerar` |

### `pkg/application/sintese_schemas.py`
> Schemas Pydantic de structured output das sínteses, portados verbatim do `schemas.py` legado. Usados por `SinteseService` (via `LLMClient.structured`). Não há outros consumidores em `src` (grep).

| Classe | Campos |
|---|---|
| `SinteseGeralNumero` | `valor: str`, `rotulo: str`, `icone: Literal["clock","users","percent","currency","chart","check"] \| None` |
| `SinteseGeralCitacao` | `texto: str`, `persona_id: str` |
| `SinteseGeralHighlight` | `texto: str`, `bloco_origem: str \| None` |
| `SinteseGeralOut` | `resposta_objetivo: str`, `highlights: list[SinteseGeralHighlight]`, `divergencias: list[str] \| None`, `citacao_destaque: SinteseGeralCitacao \| None`, `numeros: list[SinteseGeralNumero] \| None` |
| `CitacaoBloco` | `texto: str`, `persona_id: str` |
| `SinteseBlocoOut` | `sintese: str`, `destaques: list[CitacaoBloco]` (default `[]`) |

### `pkg/application/roteiro.py`
> Utilitários puros de roteiro: parse de roteiro em texto livre para `[{bloco, pergunta}]`, normalização do roteiro estruturado v2 e montagem do prompt "ficha" da persona quando não há prompt calibrado. Só usa `json`/`re`.

Constantes: `NAO_INFORMADO = "Não informado"` (caixa diferente da de `camada_psicografica.py`/`questionario_prompts.py`, intencional), `_BLOCO_PADRAO = "Geral"`, `_RE_TITULO_BLOCO` (`#`, `##`, `###`, `BLOCO:`, `TEMA:`, aceita `：` fullwidth), `_RE_NUMERACAO` (`1.` / `1)`), `_TAMANHO_MINIMO_PROMPT_CALIBRADO = 100`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_titulo_de_bloco(linha) -> str \| None` | 22 | Título do bloco se a linha é cabeçalho, senão `None`. | nenhum | `parse_roteiro` |
| `_pergunta_da_linha(linha) -> str \| None` | 32 | É pergunta se contém `?` ou começa numerada; remove a numeração; vazio → `None`. | nenhum | `parse_roteiro` |
| `parse_roteiro(text) -> list[dict]` | 43 | Percorre linhas não vazias, atualiza o bloco corrente nos cabeçalhos e acumula perguntas `{bloco, pergunta}` (bloco inicial "Geral"). | nenhum | `EntrevistaService.iniciar_entrevista` |
| `parece_roteiro_estruturado(obj) -> bool` | 72 | `True` se é dict com `blocos` lista. | nenhum | Sem chamador em `src` (só `tests/unit/test_roteiro.py`) |
| `perguntas_de_roteiro_estruturado(roteiro) -> list[dict]` | 77 | Achata `RoteiroEstruturadoInput.blocos[].perguntas` em `{bloco: titulo_bloco, pergunta}` preservando ordem. | nenhum | `routes/entrevistas.py:iniciar_entrevista_v2`, `gerar_entrevista_v2` |
| `_formatar_perguntas(perguntas) -> str` | 94 | Linhas `[bloco] pergunta`. | nenhum | `_prompt_calibrado` |
| `_formatar_lista(lst) -> str` | 99 | Junta itens truthy com vírgula; vazio/não-lista → `NAO_INFORMADO`. | nenhum | `montar_prompt_persona` |
| `_formatar_timeline(tl) -> str` | 106 | Até 6 eventos dict como `  - ano: descricao [tipo]`; nada → `NAO_INFORMADO`. | nenhum | `montar_prompt_persona` |
| `_prompt_calibrado(persona_dados, perguntas) -> str \| None` | 122 | Se `prompt_simulacao` tem >100 chars, devolve prompt + instruções de realismo + perguntas; senão `None`. | nenhum | `montar_prompt_persona` |
| `montar_prompt_persona(persona_dados, perguntas) -> str` | 156 | Usa o prompt calibrado se houver; senão monta a ficha completa (demografia, narrativa/timeline, Big Five, axiomas, conhecimento, característica marcante, regras de realismo, formato JSON) com fallback para `identidade_completa.identity_core`, seguida das perguntas. | nenhum | `EntrevistaService._montar_mensagens` |

Observação: no único chamador, `_montar_mensagens` só chega a `montar_prompt_persona` quando o prompt calibrado está ausente/curto; o ramo `_prompt_calibrado` só dispara se `persona_dados["prompt_simulacao"]` tiver >100 chars e a variável local `prompt_simulacao` não — cenário raro (não determinável pela leitura se ocorre na prática).

### `pkg/application/questionario_service.py`
> Geração efêmera (sem banco) de roteiro/questionário qualitativo via LLM. Dois caminhos: genérico (um `structured` com schema recebido da borda HTTP, `RoteiroEstruturadoInput`) e por foco (validação = 1 chamada; exploratório = 3 chamadas encadeadas). Depende de `questionario_focos.Foco`, `questionario_prompts` (prompts e schemas) e `llm_usage_context.OP_QUALI_QUESTIONNAIRE`.

Constante: `SYSTEM` — system prompt do roteiro genérico (funil aquecimento → exploração → encerramento; perguntas abertas, leigas, concretas, um tema por pergunta).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_montar_user_prompt(objetivo, grupo_nome, contexto, foco=None) -> str` | 53 | Concatena objetivo, foco (texto livre, se houver), público/grupo, materiais de contexto e instruções de 4–7 blocos. | nenhum | `QuestionarioService.gerar` |
| `_bloco(titulo, perguntas) -> dict \| None` | 151 | Limpa perguntas vazias e título; devolve `{titulo_bloco, perguntas}` ou `None` se faltar título ou perguntas. | nenhum | `_blocos_da_validacao`, `_blocos_do_exploratorio` |
| `_blocos_da_validacao(guia) -> list[dict]` | 157 | Converte `GuiaValidacao.blocos_perguntas` em blocos da tela, descartando vazios. | nenhum | `QuestionarioService.gerar_por_foco` |
| `_blocos_do_exploratorio(guia) -> list[dict]` | 162 | "Aquecimento" + um bloco por tópico (amplas + mergulho profundo + adicionais; follow-ups ficam fora) + "Encerramento". | nenhum | `QuestionarioService.gerar_por_foco` |

#### Classe `QuestionarioService`
Sem estado; orquestra as chamadas LLM do roteiro.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `gerar(objetivo, grupo_nome, contexto, *, foco=None, llm, schema)` | 83 | Uma chamada `llm.structured([SYSTEM, user], schema)` no escopo `OP_QUALI_QUESTIONNAIRE`; devolve a instância do schema. | LLM | `routes/questionarios.py:gerar_questionario` (foco não reconhecido) |
| `gerar_por_foco(objetivo, foco, grupo, *, llm) -> dict` | 100 | Validação: `GuiaValidacao` → `{blocos, introducao, guia}`. Exploratório: `PerguntasPesquisa` → `TopicosChave` → `GuiaExploratorio`, devolvendo `{blocos, introducao: None, guia: {perguntas_pesquisa, topicos_chave, ...guia}}`. Todas no escopo `OP_QUALI_QUESTIONNAIRE`. | LLM (1 ou 3 chamadas) | `routes/questionarios.py:gerar_questionario` |

### `pkg/application/questionario_focos.py`
> Catálogo dos quatro focos de pesquisa do setup da Quali (revisão metodológica de 19/05/2026). O foco decide o processo (`validacao` adapta template fixo; `exploratorio` gera perguntas→tópicos→guia) e fornece explicação técnica + referência (template ou exemplos) para os prompts.

| Classe / tipo | Campos |
|---|---|
| `FocoPesquisa` (Literal) | `percepcao_marca`, `proposta_valor`, `comportamento_consumo`, `exploracao_livre` |
| `Processo` (Literal) | `validacao`, `exploratorio` |
| `Foco` (dataclass frozen) | `nome: str`, `processo: Processo`, `explicacao: str`, `referencia: str` |

`FOCOS`: `percepcao_marca` (validação, `_TEMPLATE_MARCA`, 5 blocos), `proposta_valor` (validação, `_TEMPLATE_PROPOSTA`, 4 blocos), `comportamento_consumo` (exploratório, 9 exemplos), `exploracao_livre` (exploratório, 10 exemplos).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `obter_foco(chave) -> Foco \| None` | 196 | Busca em `FOCOS`; chave vazia/desconhecida → `None` (roteiro genérico). | nenhum | `routes/questionarios.py:gerar_questionario` |

### `pkg/application/questionario_prompts.py`
> Prompts e schemas Pydantic do roteiro por foco. Corrige defeitos do documento original (introdução da validação como texto único, campo `pergunta_de_pesquisa` para rastreabilidade, perfil B2B/B2C nas quatro chamadas, exemplo da etapa 1 em JSON). Depende de `questionario_focos.Foco`.

Constantes: `NAO_INFORMADO = "não informado"`, `_SYSTEM_PESQUISADOR` (= `SYSTEM_GUIA_EXPLORATORIO` = `SYSTEM_GUIA_VALIDACAO`), `SYSTEM_PERGUNTAS_PESQUISA`, `SYSTEM_TOPICOS`, `_FORMATO_JSON`, `_TOM_BASE` (template com `{extra}`).

| Classe | Campos |
|---|---|
| `DadosDoGrupo` (dataclass frozen) | `nome`, `resumo`, `atributos`, `contexto_produto`, `tipo_perfil` (`"b2b"`/`"b2c"`), todos `str \| None` |
| `PerguntasPesquisa` | `perguntas_pesquisa: list[str]` (5–7 itens) |
| `TopicoChave` | `topico: str`, `descricao: str` |
| `TopicosChave` | `topicos_chave: list[TopicoChave]` (3–5) |
| `PerguntaDetalhada` | `pergunta: str`, `follow_ups: list[str]`, `pergunta_de_pesquisa: str` |
| `SecaoTopico` | `topico_nome: str`, `perguntas_amplas: list[PerguntaDetalhada]`, `mergulho_profundo: PerguntaDetalhada`, `perguntas_adicionais: list[PerguntaDetalhada]` |
| `GuiaExploratorio` | `introducao_aquecimento: list[PerguntaDetalhada]`, `exploracao_principal: list[SecaoTopico]`, `encerramento: list[str]` |
| `BlocoValidacao` | `topico_nome: str`, `perguntas: list[str]` |
| `GuiaValidacao` | `introducao: str`, `blocos_perguntas: list[BlocoValidacao]` |

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_valor(v) -> str` | 168 | `strip`; vazio/`None` → `NAO_INFORMADO`. | nenhum | `_dados_de_entrada` |
| `_dados_de_entrada(grupo, objetivo, foco, *extras) -> str` | 173 | Bloco "INPUT DATA" com dados do grupo (tipo perfil em maiúsculas), objetivo, foco, explicação técnica e pares extras `(rótulo, valor)`. | nenhum | as quatro `prompt_*` |
| `prompt_perguntas_pesquisa(grupo, objetivo, foco) -> list[dict]` | 193 | Mensagens (system `SYSTEM_PERGUNTAS_PESQUISA` + user) da etapa 1 do exploratório: 5–7 perguntas de pesquisa. | nenhum | `QuestionarioService.gerar_por_foco` |
| `_lista(itens) -> str` | 239 | Itens como linhas `- item`. | nenhum | `prompt_topicos`, `prompt_guia_exploratorio` |
| `prompt_topicos(grupo, objetivo, foco, perguntas) -> list[dict]` | 243 | Etapa 2: agrupa as perguntas de pesquisa em 3–5 tópicos-chave (system `SYSTEM_TOPICOS`). | nenhum | `QuestionarioService.gerar_por_foco` |
| `prompt_guia_exploratorio(grupo, objetivo, foco, perguntas, topicos) -> list[dict]` | 295 | Etapa 3: guia em funil personalizado usando perguntas, tópicos e exemplos do foco como referência de estilo. | nenhum | `QuestionarioService.gerar_por_foco` |
| `prompt_guia_validacao(grupo, objetivo, foco) -> list[dict]` | 362 | Etapa única da validação: adapta o template (regra 80/20, mesmos blocos, sem colchetes remanescentes) e gera introdução ao entrevistado. | nenhum | `QuestionarioService.gerar_por_foco` |

### `pkg/application/settings_service.py`
> Configurações de LLM: provider/model vêm do `Settings` (Secret Manager); a UI ajusta só `temperature`, `max_tokens`, `top_p`, persistidos na tabela `settings`. Export/import SQLite do legado foi cortado.

#### Classe `SettingsService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow, settings)` | 20 | Guarda UoW e config. | nenhum | `dependencies.py` |
| `_provider_status() -> dict` | 24 | `{openai: bool(openai_api_key), azure: bool(azure key e endpoint)}`. | nenhum | `get_settings`, `save_settings` |
| `get_settings() -> dict` | 31 | Lê `llm_temperature` (default 0.8), `llm_max_tokens` (4096), `llm_top_p` (1.0) do banco e devolve com provider/model do config e `provider_status`. | DB | GET `/settings` (`routes/settings.py`) |
| `save_settings(*, temperature, max_tokens, top_p) -> dict \| None` | 49 | Se o provider efetivo não está configurado, loga warning e devolve `None`; senão grava os três valores como string e faz commit. | DB (commit), log | POST `/settings` |

### `pkg/application/preview_service.py`
> Preview de personas: gera perfis básicos (etapa 2, sem identidades) via LLM e mantém o CRUD da tabela de previews por usuário. Depende de `geracao.GeradorPersonas`/`make_camada`, `OP_PERSONA_PROFILES`, erro `PreviewNaoEncontrado`.

#### Classe `PreviewService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow)` | 15 | Guarda o UoW. | nenhum | `dependencies.py` |
| `gerar_preview(quantidade, instrucoes, *, llm, grupo=None, atributos=None, user_id=None, tenant_id=None) -> list[dict]` | 18 | Chama o método PRIVADO `GeradorPersonas._gerar_perfis_basicos` no escopo `OP_PERSONA_PROFILES`, salva os perfis em `previews` e devolve-os. | LLM, DB (commit) | POST `/personas/gerar-preview` |
| `listar(user_id) -> list[dict]` | 46 | Lista previews do usuário (`id, perfil, criado_em, instrucoes, grupo`). | DB | GET `/personas/preview` |
| `atualizar(preview_id, perfil, user_id) -> dict` | 60 | Atualiza o perfil; não encontrado → `PreviewNaoEncontrado`. | DB (commit) | PUT `/personas/preview/{id}` |
| `deletar(preview_id, user_id) -> dict` | 67 | Remove um preview; não encontrado → `PreviewNaoEncontrado`. | DB (commit) | DELETE `/personas/preview/{id}` |
| `limpar(user_id) -> dict` | 74 | Remove todos os previews do usuário. | DB (commit) | DELETE `/personas/preview` |

### `pkg/application/job_ticket_service.py`
> Ticket JWT (HS256, mesmo `sse_ticket_secret` do `gerar-direto`) para o SSE do job de orquestração assíncrona. Diferenças deliberadas: carrega claim `job_id` (ROLL-10) e NÃO é de uso único (reconexão permitida, ROLL-09), portanto não toca no Redis. Depende de `PyJWT` e dos erros `TicketInvalido`/`TicketDeOutroJob`.

#### Classe `JobTicketService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(*, ticket_secret, ticket_ttl)` | 30 | Guarda segredo e TTL (segundos). | nenhum | `dependencies.py` |
| `emitir(user_id, job_id) -> dict` | 34 | Emite JWT com `sub`, `job_id`, `jti` (uuid4, só rastreabilidade), `iat`, `exp=iat+ttl`; devolve `{ticket, expires_in}`. | nenhum | `routes/orquestracao.py` (POST de criação do job) |
| `validar(ticket, job_id) -> str` | 47 | Decodifica HS256; erro de assinatura/expiração ou falta de `sub`/`job_id` → `TicketInvalido` (401); `job_id` diferente → `TicketDeOutroJob` (403). Devolve o `sub`. | nenhum | `routes/orquestracao.py` (GET `/{job_id}/stream`) |

### Diagramas

#### Ciclo de vida de uma entrevista (stream único `POST /entrevistas/v2/gerar`)

```mermaid
sequenceDiagram
    participant Front as Front
    participant Rota as RotaEntrevistas
    participant Sint as SinteseService
    participant Ent as EntrevistaService
    participant LLM as LLMClient
    participant DB as Repos via UoW

    Front->>Rota: POST /entrevistas/v2/gerar
    Rota->>Sint: gerar_entrevista_stream
    Sint->>Ent: _iniciar_entrevista_v2_events
    Ent->>DB: criar Entrevista pendente e ler personas
    Ent-->>Sint: iniciada com entrevista_id
    Sint-->>Front: SSE iniciada
    Ent->>DB: status processando
    loop cada persona em paralelo limitada por Semaphore
        Ent->>DB: criar_status_persona
        Ent->>Ent: resolver prompt_simulacao e montar mensagens
        Ent->>LLM: chat max_tokens 8000
        LLM-->>Ent: JSON de respostas
        alt sucesso
            Ent->>DB: inserir_respostas e status concluido
        else falha
            Ent->>DB: status_persona erro
        end
        Ent-->>Sint: progress
        Sint-->>Front: SSE progress fase geracao 0 a 60
    end
    Ent->>DB: status concluido com processadas
    Ent-->>Sint: done suprimido
    loop cada bloco e cada pergunta
        Sint->>LLM: structured SinteseBlocoOut ou chat da pergunta
        Sint->>DB: salvar_sintese ou salvar_sintese_pergunta
        Sint-->>Front: SSE progress fase sintese 60 a 90
    end
    Sint->>LLM: structured SinteseGeralOut
    Sint->>DB: salvar_sintese_geral
    Sint-->>Front: SSE progress fase sintese_geral 90 a 99
    Sint->>Ent: resultados_entrevista
    Ent->>DB: f_resultado_entrevista
    Ent-->>Sint: dict de resultados e amostra
    Sint-->>Front: SSE resultado
```

#### Geração de questionário (`POST /questionarios/gerar`)

```mermaid
flowchart TD
    A["POST /questionarios/gerar"] --> B["obter_foco(payload.foco)"]
    B -->|"None"| C["QuestionarioService.gerar"]
    C --> C1["_montar_user_prompt (objetivo, foco livre, grupo, contexto)"]
    C1 --> C2["llm.structured com SYSTEM e RoteiroEstruturadoInput"]
    C2 --> Z["RoteiroGeradoOut(blocos)"]
    B -->|"Foco"| D["DadosDoGrupo via GrupoService (fallback: só nome)"]
    D --> E["QuestionarioService.gerar_por_foco"]
    E --> F{"foco.processo"}
    F -->|"validacao"| V1["prompt_guia_validacao (template do foco)"]
    V1 --> V2["llm.structured GuiaValidacao"]
    V2 --> V3["_blocos_da_validacao + introducao + guia"]
    F -->|"exploratorio"| X1["prompt_perguntas_pesquisa"]
    X1 --> X2["llm.structured PerguntasPesquisa (5 a 7)"]
    X2 --> X3["prompt_topicos"]
    X3 --> X4["llm.structured TopicosChave (3 a 5)"]
    X4 --> X5["prompt_guia_exploratorio"]
    X5 --> X6["llm.structured GuiaExploratorio"]
    X6 --> X7["_blocos_do_exploratorio: Aquecimento, tópicos, Encerramento"]
    V3 --> Y["RoteiroGeradoOut(foco, blocos, introducao, guia)"]
    X7 --> Y
    E -.->|"exceção"| ERR["HTTP 502"]
    C -.->|"exceção"| ERR
```

---

<a id="parte-3"></a>

## Parte 3 — Aplicação: geração de personas

Escopo: `pkg/application/geracao/{__init__,gerador_personas,schemas_v3,corpus_fala,entrada_do_resumo,progress}.py`, `pkg/application/persona_generation.py`, `pkg/application/persona_service.py` e `pkg/application/gerar_direto_stream_service.py` (commit `e73c36ef`). A `CamadaPsicografica` (`geracao/camada_psicografica.py`) é documentada em outra seção; aqui aparecem só as chamadas feitas a ela.

Visão geral do pipeline (5 chamadas de LLM por persona + 1 a 2 chamadas de grupo):

1. **Briefing** (`GeradorPersonas._gerar_atributos`): 1 chamada `structured` → `PersonaSchemaV3`, convertida para o formato legado de "categorias".
2. **Perfis demográficos** (`GeradorPersonas._gerar_perfis_basicos`): 1 chamada `structured` → `ListaPersonasV3` (com retry e top-up), depois correção determinística de aderência aos atributos.
3. **Por persona** (`PersonaGenerationService._worker_persona`): perfil de voz (sem LLM), motivação JTBD (sorteio), narrativa, personalidade + axiomas, conhecimento + ignorância, âncoras + mídia, resumo (5 chamadas de LLM na camada psicográfica), prompt de simulação (template), persistência.

---

### `pkg/application/geracao/__init__.py`
> Fachada do subpacote do "motor psicográfico v3". Reexporta `CamadaPsicografica`, `GeradorPersonas` e `PersonaCountError` e oferece a fábrica `make_camada`. Depende de `ports.LLMClient`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `make_camada(llm: LLMClient) -> CamadaPsicografica` | 13 | Instancia `CamadaPsicografica(llm)`. Nenhuma configuração adicional. | nenhum | `persona_generation.py:_worker_persona`, `gerar_personas_sse`, `gerar_direto_sse`; `persona_service.py:gerar_atributos`; `preview_service.py:gerar_preview`; `entrevista_service.py` (linhas 587, 655) |

---

### `pkg/application/geracao/gerador_personas.py`
> Implementa as duas fases "de grupo" da geração: Briefing (Etapa 1, `_gerar_atributos`) e Perfis demográficos (Etapa 2, `_gerar_perfis_basicos`), incluindo normalização da ficha demográfica, reconciliação de contagem com o LLM e correção determinística (round-robin) dos perfis contra os atributos definidos. Usa `CamadaPsicografica._llm.structured(...)` diretamente e os schemas `PersonaSchemaV3`/`ListaPersonasV3` de `schemas_v3`. Externos: `pydantic`, `re`, `unicodedata`, `json`.

#### Constantes e classes sem métodos

| Nome | Linha | Conteúdo |
|---|---|---|
| `PERSONA_TOPUP_MAX_TENTATIVAS` | 21 | `3` — teto de chamadas de "top-up" quando o LLM devolve menos perfis que o pedido. |
| `PERFIL_LOTE_MAX_RETRIES` | 26 | `3` — teto de tentativas de UMA chamada de lote que lança exceção. |
| `PersonaCountError(RuntimeError)` | 29 | Erro quando não se obtém a quantidade exata de perfis. |
| `_ListaPerfisB2C` / `_ListaPerfisB2B` | 36 / 40 | Wrappers Pydantic `perfis: List[PerfilDemografico*]`. Sem uso no pacote (código morto). |
| `GeradorPersonas.DEMOGRAFICOS_COMUNS` / `_B2C` / `_B2B` | 151–168 | Listas `(id, nome)` canônicas: comuns = faixa_etaria, genero, localizacao; B2C = ocupacao, escolaridade, estado_civil, classe_social; B2B = setor_atividade, porte_empresa, cargo, autoridade_decisao, kpis_profissionais. |
| `GeradorPersonas.DEFAULTS_DEMOGRAFICOS` | 170 | Tags default por id demográfico (ex.: faixa_etaria → "18 a 65 anos"). |
| `GeradorPersonas.MAX_COMPORTAMENTAIS` | 184 | `5` — teto de atributos comportamentais/contextuais e de valores por atributo no prompt. |
| `_IDS_DEMOGRAFICOS_B2B` / `_IDS_DEMOGRAFICOS_PADRAO` / `_IDS_FIRMOGRAFICOS_PADRAO` | 467 / 470 / 478 | Conjuntos de ids usados para inferir B2B e separar atributos "custom" dos padrão. |
| `_CAMPOS_B2B_POR_SUBSTRING` | 659 | `setor_atividade`, `porte_empresa`, `autoridade_decisao`, `cargo` — corrigidos por substring. |

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_strip_accents(s) -> str` | 47 | Converte não-string em `str(s or "")`, normaliza NFD e remove marcas combinantes (acentos). | nenhum | `_norm`, `_classe_tokens` |
| `_norm(s) -> str` | 53 | `_strip_accents` + `lower()` + `strip()`: base de comparações tolerantes. | nenhum | quase todos os helpers e `_corrigir_*` |
| `_parse_faixa_etaria(tag) -> Optional[Tuple[int,int]]` | 58 | Extrai números de 1–3 dígitos: com 2+ devolve `(min, max)` dos dois primeiros; com 1 devolve `(n, n)`; sem número devolve `None`. | nenhum | `GeradorPersonas._corrigir_idade` |
| `_classe_tokens(s) -> set` | 69 | Extrai tokens de classe social `A1..C2`, `D`, `E` (maiúsculas, sem acento); se não houver, captura letras soltas `A`–`E`. | nenhum | `_corrigir_classe_social` |
| `_nivel_escolaridade(s) -> Optional[str]` | 79 | Classifica em `pos`/`superior`/`medio`/`fundamental` por palavras-chave (ordem de precedência fixa); `None` se não reconhecer. | nenhum | `_corrigir_perfil` (via `_corrigir_por_nivel`) |
| `_nivel_civil(s) -> Optional[str]` | 92 | Classifica em `solteiro`/`casado` (inclui união)/`divorciado` (inclui separado)/`viuvo`; `None` caso contrário. | nenhum | `_corrigir_perfil` (via `_corrigir_por_nivel`) |
| `_atributos_com_tags(atributos) -> Iterator[(cat_id, id, nome, tags)]` | 101 | Gerador que percorre `categorias[].atributos[]`; `cat_id` = `_norm(id ou nome)`; id do atributo = `id` ou nome normalizado; descarta tags em branco e não emite atributo sem tag. Entrada não-dict não emite nada. | nenhum | `_indexar_atributos`, `_extrair_atributos_customizados` |
| `_genero_norm(s) -> str` | 128 | Mapeia gênero para `m`/`f`/`nb` por palavras-chave; senão devolve o texto normalizado. | nenhum | `_corrigir_genero` |

#### Classe `GeradorPersonas`
Orquestra Briefing e Perfis demográficos sobre uma `CamadaPsicografica` (usa o `LLMClient` dela via `self.camada._llm`). A docstring ainda aponta `services/persona._construir_dados_persona` (código legado); hoje as etapas seguintes ficam em `persona_generation._worker_persona`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(camada: CamadaPsicografica)` | 145 | Guarda a camada em `self.camada`. | nenhum | `persona_generation.py:gerar_personas_sse`, `gerar_direto_sse`; `persona_service.py:gerar_atributos`; `preview_service.py:gerar_preview` |
| `_esperados_demograficos(tipo_publico) -> List[(id, nome)]` | 186 | Devolve `DEMOGRAFICOS_COMUNS` + `DEMOGRAFICOS_B2B` se `tipo_publico == "B2B"`, senão + `DEMOGRAFICOS_B2C`. | nenhum | `_normalizar_demograficos` |
| `_demograficos_completos(atributos_cat, esperados) -> List[dict]` | 191 | Monta a ficha demográfica fechada na ordem canônica: usa as tags do LLM quando existem; senão `DEFAULTS_DEMOGRAFICOS[id]` ou `["—"]`. Atributos fora dos esperados são descartados. | nenhum | `_normalizar_demograficos` |
| `_limitar_atributos_livres(atributos_cat) -> List[dict]` | 210 | Corta em `MAX_COMPORTAMENTAIS` e preenche `tags` vazias com `["—"]` (muta os dicts). | muta a lista de entrada | `_normalizar_demograficos` |
| `_normalizar_demograficos(atributos, tipo_publico) -> dict` | 224 | Para cada categoria: `demograficos` → `_demograficos_completos`; `comportamentais`/`contextuais` → `_limitar_atributos_livres`. Grava `atributos["tipo_publico"]`. Não-dict é devolvido intacto. | muta `atributos` in place | `_gerar_atributos` |
| `async _gerar_atributos(instrucoes, quantidade, tipo_publico=None, nome_grupo=None, perfil_personas=None, contexto_produto=None) -> dict` | 247 | Etapa 1 (Briefing v3). Normaliza `tipo_publico` (B2C/B2B ou deixa o LLM decidir, preferindo B2C), monta prompt system+user com diretrizes de análise, geografia, B2B/B2C e faixas de renda 2024, e chama `llm.structured(response_model=PersonaSchemaV3, temperature=0.3)`. Em qualquer exceção usa um dict de fallback mínimo. Resolve o tipo final (parâmetro, `metadata.tipo_publico` ou B2C), converte com `_adapter_v3_to_legacy` e normaliza com `_normalizar_demograficos`. | LLM (1 chamada); `print` em fallback | `persona_service.py:PersonaService.gerar_atributos`; `gerar_personas` |
| `_adapter_v3_to_legacy(v3_data, tipo_publico, quantidade) -> dict` (static) | 365 | Converte o dump de `PersonaSchemaV3` no formato legado `{tipo_publico, nome_grupo, resumo_grupo, resumo_contexto_produto, categorias:[comportamentais, demograficos], _v3_briefing}`. Demográficos: comuns + B2C (ocupações, escolaridade, estado civil, classes) ou B2B (setor, porte, cargos, autoridade, KPIs fixos). Comportamentais: `chave`→`id`, `rotulo` (ou chave em Title Case)→`nome`, `valores`→`tags`. `quantidade` não é usado. | nenhum | `_gerar_atributos` |
| `_formatar_atributos_para_prompt(atributos) -> str` (static) | 425 | Renderiza categorias/atributos em texto `[Categoria]` + `- Atributo: tag1, tag2`. | nenhum | sem chamador no pacote (código morto) |
| `_indexar_atributos(atributos) -> (demo, comp)` (static) | 446 | Separa atributos com tags em `demo = {id: tags}` (categoria contendo "demograf") e `comp = [{id, nome, tags}]` (demais categorias). | nenhum | `_validar_e_corrigir_perfis`, `_inferir_tipo_publico` |
| `_extrair_atributos_customizados(atributos) -> (demo_custom, firmo_custom)` (static) | 484 | Coleta atributos demográficos/firmográficos cujo id NÃO está nos conjuntos padrão — campos livres definidos pelo usuário. | nenhum | `_validar_e_corrigir_perfis` |
| `_inferir_tipo_publico(atributos) -> str` (static) | 506 | `B2B` se houver lista não vazia em `setor_atividade`/`porte_empresa`/`cargos`/`autoridade_decisao` no topo, ou id demográfico exclusivo de B2B; senão `B2C` (também para não-dict). | nenhum | `_resolver_tipo_publico` |
| `_aplicar(p, i, campo, tags, relatorio, nome, rotulo=None)` (static) | 542 | Escolhe `tags[i % len(tags)]` (round-robin), anexa linha ao relatório e grava em `p[campo]`; devolve a tag. | muta `p` e `relatorio` | `_corrigir_genero`, `_corrigir_classe_social`, `_corrigir_por_nivel`, `_corrigir_localizacao`, `_corrigir_por_substring` |
| `_corrigir_genero(p, i, tags, relatorio, nome)` (static) | 550 | Se o gênero normalizado do perfil não está entre os das tags, aplica a tag da vez. | muta `p` | `_corrigir_perfil` |
| `_corrigir_classe_social(p, i, tags, relatorio, nome)` (static) | 556 | Compara tokens de classe (`_classe_tokens`); sem interseção, aplica a tag (rótulo "classe"). | muta `p` | `_corrigir_perfil` |
| `_corrigir_idade(p, i, tags, relatorio, nome)` (static) | 563 | Se a idade não cai em nenhuma faixa parseada, faz clamp na faixa `i % n` (ou ponto médio se idade ausente/0) e registra. Não copia a tag. | muta `p["idade"]` | `_corrigir_perfil` |
| `_corrigir_por_nivel(p, i, tags, relatorio, nome, campo, fn_nivel)` (static) | 583 | Compara por nível classificado (`fn_nivel`), não por texto; se o nível do perfil não está entre os alvos, aplica a tag. | muta `p` | `_corrigir_perfil` (escolaridade, estado_civil) |
| `_corrigir_localizacao(p, i, tags, relatorio, nome)` (static) | 593 | Casa `cidade` por substring nos dois sentidos; se todas as tags forem genéricas ("brasil", "nacional", "regi…") não corrige. Senão aplica a tag e separa "Cidade, UF" em `cidade`/`estado`. | muta `p` | `_corrigir_perfil` |
| `_corrigir_por_substring(p, i, tags, relatorio, nome, campo)` (static) | 614 | Casa se valor ⊂ tag ou tag ⊂ valor (normalizados); vazio nunca casa; senão aplica a tag. | muta `p` | `_corrigir_perfil` (ocupacao→`profissao`, campos B2B) |
| `_corrigir_comportamentais(p, i, comp, relatorio, nome)` (static) | 621 | Reconstrói `p["atributos_comportamentais"]` com exatamente um `{id, nome, valor}` por atributo do briefing: mantém valor válido (com o casing da tag) ou atribui `tags[i % n]` registrando a troca. | muta `p` | `_corrigir_perfil` |
| `_valores_custom(custom, i) -> List[dict]` (static) | 650 | Atribui um valor round-robin por atributo custom, sem relatório. | nenhum | `_corrigir_perfil` |
| `_corrigir_perfil(p, i, demo, comp, demo_custom, firmo_custom, relatorio)` | 666 | Aplica as regras na ordem canônica: gênero, classe, idade, escolaridade, estado civil, localização, ocupação (campo `profissao`), campos B2B presentes, comportamentais, e grava `atributos_demograficos`/`atributos_firmograficos` custom. | muta `p` | `_validar_e_corrigir_perfis` |
| `_validar_e_corrigir_perfis(perfis, atributos) -> List[dict]` | 705 | Indexa atributos; sem nada a validar devolve os perfis intactos. Senão corrige cada perfil e imprime até 30 linhas do relatório de correções. | muta perfis; `print` | `_gerar_perfis_basicos` |
| `_perfil_v3_para_flat(p, tipo_publico, is_b2b) -> dict` (static) | 739 | Achata `PersonaIndividualV3`: dump de `demografia` + `frase_axioma`, `descricao`, `ganhos`, `dores`, `necessidades`, `atributos_comportamentais` (`{id, nome, valor}`), `tipo_publico`; em B2B mescla o dump de `b2b`. | nenhum | `_gerar_lote` |
| `_resolver_tipo_publico(atributos) -> str` | 757 | Usa `atributos["tipo_publico"]` se for B2C/B2B, senão `_inferir_tipo_publico`; grava o resultado de volta em `atributos`. | muta `atributos` | `_gerar_perfis_basicos` |
| `_agregar_metadata(perfis, atributos, contexto_produto, resumo_grupo, nome_grupo)` (static) | 773 | Carimba em cada perfil os campos não vazios `contexto_produto_servico`, `resumo_grupo`, `nome_grupo`, `atributos_definidos`. | muta perfis | `_gerar_perfis_basicos` |
| `async _gerar_perfis_basicos(quantidade, atributos=None, contexto_produto=None, resumo_grupo=None, nome_grupo=None) -> List[dict]` | 791 | Etapa 2. Resolve B2B/B2C, serializa `_v3_briefing` (ou `atributos`) como JSON de entrada e chama `_gerar_lote(quantidade)`. Faz até `PERSONA_TOPUP_MAX_TENTATIVAS` top-ups pedindo as faltantes, trunca excesso e lança `PersonaCountError` se ainda faltar. Depois `_validar_e_corrigir_perfis` e `_agregar_metadata`. | LLM (1 a 1+3 lotes, cada um com até 3 tentativas); `print` | `persona_generation.py:gerar_personas_sse`, `gerar_direto_sse`; `preview_service.py:gerar_preview`; `gerar_personas` |
| `async _gerar_lote(qtd_lote, retries=1) -> List[dict]` (aninhada) | 821 | Uma chamada `llm.structured(response_model=ListaPersonasV3, temperature=0.5)` com prompt de "sintetização estatística" (fidelidade às porcentagens, 80% no meio da curva, nomes Nome+Sobrenome). Em exceção re-tenta recursivamente até `PERFIL_LOTE_MAX_RETRIES` e então devolve `[]`. Achata com `_perfil_v3_para_flat`. | LLM; `print` | `_gerar_perfis_basicos` |
| `_montar_bloco_distribuicao(demo, comp, quantidade) -> str` (static) | 899 | Gera texto "DISTRIBUIÇÃO-ALVO" com cotas round-robin por tag para atributos com 2+ tags; vazio se `quantidade <= 1`. | nenhum | sem chamador no pacote (código morto) |
| `_quotas(nome, tags)` (aninhada) | 908 | Calcula `base + resto` por tag e anexa a linha `- nome: q× tag, …`. | muta `linhas` (closure) | `_montar_bloco_distribuicao` |
| `async gerar_personas(quantidade, instrucoes) -> List[dict]` | 932 | Legado (CLI/scripts): Etapa 1 + Etapa 2 e, por perfil, `camada.construir_identidade_completa(perfil)`; ignora perfis que falham. Não persiste. | LLM; `print` | sem chamador no pacote (código morto) |

---

### `pkg/application/geracao/schemas_v3.py`
> Modelos Pydantic de *structured output* das etapas do pipeline e o contrato de resposta `GET /personas/{id}`. Não há métodos nem validators: só campos (alguns com `Field(ge/le/min_length/max_length)` e `Literal`). Há duas gerações de schemas: os das "11 etapas" (legados, alguns sem uso) e os "V3" do pipeline atual de 5 chamadas por persona.

#### Etapa 1/2 — legado (Briefing e perfis por persona)

| Classe | Linha | Campos (resumo) | Uso no pacote |
|---|---|---|---|
| `AtributoTag` | 26 | `id, nome, tags[]` | via `Categoria` |
| `Categoria` | 32 | `id, nome, atributos: List[AtributoTag]` | via `BriefingB2C/B2B` |
| `BriefingB2C` | 38 | `tipo_publico="B2C"`, `nome_grupo`, `resumo_grupo`, `resumo_contexto_produto=""`, `categorias` | importado em `gerador_personas.py`, não usado |
| `BriefingB2B` | 50 | idem + `setor_atividade[]`, `porte_empresa[]`, `cargos[]`, `autoridade_decisao[]` | importado, não usado |
| `AtributoEscolhido` | 67 | `id, nome, valor` | via `PerfilDemograficoBase` |
| `PerfilDemograficoBase` | 77 | `nome_completo, idade, genero, cidade, estado, bairro="", escolaridade, classe_social, renda_familiar, estado_civil, tem_filhos, numero_filhos=0, frase_axioma, descricao, atributos_comportamentais[], ganhos[], dores[], necessidades[]` | base |
| `PerfilDemograficoB2C` | 106 | + `tipo_publico="B2C"`, `profissao`, `cargo=""` | só em `_ListaPerfisB2C` (morto) |
| `PerfilDemograficoB2B` | 112 | + `profissao, cargo, setor_atividade, porte_empresa, autoridade_decisao, caracteristicas_empresa, responsabilidades_profissionais[], processo_decisao, exposicao_risco, ambicao_evolucao` | só em `_ListaPerfisB2B` (morto) |

#### Etapas 4–11 — legado (por persona, chamadas separadas)

| Classe | Linha | Campos (resumo) | Uso no pacote |
|---|---|---|---|
| `EventoTimeline` / `RelacionamentoImportante` / `ContextoCultural` | 132 / 140 / 146 | evento (`ano, evento_tipo, descricao, impacto_emocional, axioma_formado?`); `nome, relacao, dinamica`; `geracao, referencias[], slang_origem` | via `NarrativaOutput` |
| `NarrativaOutput` | 152 | `timeline[], eventos_chave[], status_atual, relacionamentos_importantes[], contexto_cultural` | sem uso |
| `OceanBigFive` | 164 | 5 traços `float` em `[0,1]` | sem uso direto |
| `EstiloComunicacao` / `TomadaDecisao` | 172 / 178 | `tom_base, faixa_formalidade[2], qualia[]`; `tolerancia_risco, nivel_paciencia` (Alta/Média/Baixa), `estilo` (Maximizador/Satisfeito), `racionalidade` | via `PersonalidadeOutput` |
| `PersonalidadeOutput` | 185 | `estilo_comunicacao, tomada_decisao, valores_schwartz[]` (OCEAN injetado fora) | `camada_psicografica.extrair_personalidade` |
| `AxiomasOutput` | 196 | `valores_centrais[], anti_valores[], declaracao_visao_mundo, principios_eticos[], prioridades_vida[], visao_politica, dimensao_intima_cultural, estilo_vida` | `camada_psicografica.extrair_axiomas` |
| `ConhecimentoOutput` | 213 | `expert_topics[], intermediate_topics[], ignorant_topics[], learning_velocity, nivel_consciencia_marca, experiencia_previa[], educacao_financeira` | `camada_psicografica.extrair_conhecimento` |
| `LugarFrequente` / `ObjetoPessoal` / `MemoriaEpisodica` / `ReferenciaPessoal` | 229–246 | lugar (`frequencia` diário/semanal/mensal), objeto+significado, memória (descrição/período/emoção), referência (tipo/influência) | via `AncorasContextoOutput` |
| `AncorasContextoOutput` | 251 | listas de lugares, objetos, memórias, referências | `camada_psicografica.enriquecer_persona` |
| `DominioConhecimento` / `DominioIgnorancia` / `CrencaErrada` | 262–274 | tópico+nível; tópico+tipo (total/parcial/distorcida)+reação; crença+realidade | via `MapaIgnoranciaOutput` |
| `MapaIgnoranciaOutput` | 279 | `dominios_de_dominio[], dominios_de_ignorancia[], contradicoes_probables[], crencas_erradas[]` | `camada_psicografica.enriquecer_persona` |
| `PlataformaPrincipal` / `PlataformaSecundaria` / `ContextoUso` / `CondicaoFallback` | 290–310 | plataforma (tempo, contexto, conteúdo); secundária (função); contexto de uso; fallback (`frequencia` raro/às vezes/frequente) | via `HierarquiaMidiaOutput` |
| `HierarquiaMidiaOutput` | 316 | `plataforma_principal, plataformas_secundarias[], contextos_de_uso[], condicoes_de_fallback[], ausencias_notaveis[], tempo_total_diario_estimado` | `camada_psicografica.enriquecer_persona` |
| `ResumoPersonaOutput` | 329 | 6 resumos visíveis (`identidade, resumo_personalidade, resumo_consumo, resumo_comportamento, tensao_central, objetivos_motivacoes`) + não-visíveis (`resumo_demografico, resumo_narrativo, resumo_conhecimento, vulnerabilidades_medos[], expressao_comunicacao, detalhes_humanizadores[]`) | sem uso |

#### V3 — pipeline atual

| Classe | Linha | Campos (resumo) | Uso no pacote |
|---|---|---|---|
| `LocalizacoesV3` | 353 | `regioes[]` (1–3), `cidades[]` (1–10), `bairros[]` (1–10) — limites só na descrição | via `DemografiaV3` |
| `B2BBriefingV3` | 359 | `setor_atividade[], porte_empresa[], cargos[], autoridade_decisao[]` | via `PersonaSchemaV3` |
| `MetadataV3` | 366 | `nome_grupo, quantidade_personas, resumo_grupo, contexto_product_servico, tipo_publico` | via `PersonaSchemaV3` |
| `DemografiaV3` | 374 | `genero[], faixas_etarias[], geracoes[], classes_sociais[], renda_familiar[], ocupacoes[], localizacoes, escolaridade[], estado_civil[], presenca_de_filhos[]` | via `PersonaSchemaV3` |
| `AtributoGrupoV3` | 387 | `chave` (snake_case), `rotulo` (acentuado), `valores[]` (3–5) | via `PersonaSchemaV3` |
| `PersonaSchemaV3` | 393 | `metadata, demografia, atributos_comportamentais[], b2b` | `GeradorPersonas._gerar_atributos` (Briefing) |
| `DemografiaIndividualV3` | 403 | `nome_completo, idade, genero, cidade, estado, bairro, profissao, cargo, escolaridade, classe_social, renda_familiar, estado_civil, tem_filhos, numero_filhos` | via `PersonaIndividualV3` |
| `NarrativaV3` | 420 | `frase_axioma, descricao, ganhos[], dores[], necessidades[]` (3 de cada) | via `PersonaIndividualV3` |
| `B2BPersonaV3` | 428 | `caracteristicas_empresa, responsabilidades_profissionais` (str), `processo_decisao, exposicao_risco, ambicao_evolucao` | via `PersonaIndividualV3` |
| `AtributoPersonaV3` | 436 | `chave, rotulo?, valor` | via `PersonaIndividualV3` |
| `PersonaIndividualV3` | 442 | `demografia, atributos_comportamentais[], narrativa, b2b` | via `ListaPersonasV3` |
| `ListaPersonasV3` | 449 | `personas: List[PersonaIndividualV3]` com `min_length=1` | `GeradorPersonas._gerar_lote` (Perfis) |
| `EventoTimelineV3` / `RelacionamentoV3` / `ContextoCulturalV3` | 462 / 470 / 476 | evento (`ano, evento_tipo, descricao, impacto_emotional, axioma_formado?`); relação; contexto cultural | via `RespostaTimelineV3` |
| `FaseArcoCategoria` / `EpisodioMarcante` | 482 / 488 | fase `passado/presente/tendencia` + descrição + gatilho; episódio com `registro_emocional` positivo/negativo/ambiguo | via `RespostaTimelineV3` |
| `RespostaTimelineV3` | 495 | `timeline[]` (5–8), `status_atual, relacionamentos_importantes[], contexto_cultural, arco_na_categoria[]` (3), `episodio_marcante_categoria` | `camada_psicografica.criar_narrativa` (LLM 1) |
| `EstiloComunicacaoV3` / `TomadaDecisaoV3` / `OceanBigFiveV3` | 506 / 512 / 519 | tom + `faixa_formalidade: List[int]` (1–10) + qualia; decisão (Literals); OCEAN `int` 1–10 | via `RespostaPsicologicaV3` |
| `RespostaPsicologicaV3` | 527 | `ocean_big_five, estilo_comunicacao, tomada_decisao, valores_schwartz[], analise_sintese` | via `PersonalidadeEAxiomasV3` |
| `VisaoMundoV3` | 535 | `valores_centrais[], anti_valores[], declaracao_visao_mundo, principios_eticos[], prioridades_vida[], dimensao_intima_e_cultural, dimensao_politica, estilo_de_vida` | via `PersonalidadeEAxiomasV3` |
| `PersonalidadeEAxiomasV3` | 546 | `personalidade, axiomas` | `camada_psicografica.gerar_personalidade_e_axiomas` (LLM 2) |
| `ItemConhecimentoV3` / `AnaliseConhecimentoV3` | 553 / 558 | tópico+justificativa; `expert_topics[], intermediate_topics[], learning_velocity, nivel_consciencia_marca` (Usuário frequente/Casual/Não usuário), `conhecimento_pratico_cotidiano[], educacao_financeira` | via `AnaliseConhecimentoEIgnoranciaV3` |
| `ItemIgnoranciaV3` / `ItemCrencaV3` / `RespostaMapeamentoConhecimentoV3` | 567 / 573 / 578 | ignorância (tipo+reação); crença; `dominios_de_ignorancia[], contradicoes_probables[], crencas_erradas[]` | via `AnaliseConhecimentoEIgnoranciaV3` |
| `AnaliseConhecimentoEIgnoranciaV3` | 584 | `conhecimento, mapa_ignorancia` | `camada_psicografica.gerar_conhecimento_e_ignorancia` (LLM 3) |
| `LugarFrequenteV3` / `ObjetoPessoalV3` / `MemoriaEpisodicaV3` / `ReferenciaPessoalV3` | 591–608 | equivalentes V3 dos itens de âncora | via `RespostaAncorasContextoV3` |
| `RespostaAncorasContextoV3` | 613 | 4 listas de âncoras + `lugares_invisiveis[]`, `mania_domestica_bizarra`, `habito_nao_examinado` | via `AncorasEHierarquiaMidiaV3` |
| `PlataformaPrincipalV3` / `PlataformaSecundariaV3` / `ContextoUsoV3` / `CondicaoFallbackV3` / `RespostaConsumoMidiaV3` | 623–649 | equivalentes V3 da hierarquia de mídia | via `AncorasEHierarquiaMidiaV3` |
| `AncorasEHierarquiaMidiaV3` | 658 | `ancoras, hierarquia_midia` | `camada_psicografica.gerar_ancoras_e_hierarquia_midia` (LLM 4) |
| `GerarResumoV3` | 665 | 12 strings: `identity, resumo_demografico, resumo_narrativo, resumo_personalidade, resumo_conhecimento, resumo_consumo, resumo_comportamento, tensao_central, vulnerabilidades_medos, objetivos_motivacoes, expressao_comunicacao, detalhes_humanizadores` | `camada_psicografica.gerar_resumo_persona` (LLM 5) |

#### Contrato de resposta `GET /personas/{id}` (espelha `PersonaProfile` do front)

| Classe | Linha | Campos (resumo) | Uso no pacote |
|---|---|---|---|
| `TimelineEventoDetalhe` / `RelacionamentoDetalhe` | 686 / 693 | `ano?, eventoTipo?, descricao?, impacto?`; `nome, relacao, dinamica` | via `NarrativaDetalhe` |
| `NarrativaDetalhe` | 699 | `resumo, expressaoComunicacao, detalhesHumanizadores, statusAtual, timeline, relacionamentos, geracao, referenciasCulturais` (todos opcionais) | via `PersonaDetalheResponse` |
| `OceanDetalhe` / `PersonalidadeDetalhe` | 710 / 718 | OCEAN `float` default 0.5; `ocean` + resumo, tom, decisão, risco, racionalidade, comunicação, valores | idem |
| `AxiomasDetalhe` / `ConhecimentoDetalhe` | 729 / 738 | visão de mundo e listas de valores; `pontos[]` + tópicos e níveis | idem |
| `ConsumoDetalhe` / `ComportamentoDetalhe` / `AtributoComportamentalDetalhe` / `PsicologiaDetalhe` / `B2BDetalhe` | 747–771 | resumo de consumo; resumo + ganhos/dores/necessidades; `nome, valor`; tensão/objetivos/vulnerabilidades; 5 campos B2B | idem |
| `PersonaDetalheResponse` | 779 | identificação (`id, clusterId, nome`), demografia achatada (`idade, sexo, profissao, cargo, cidade, bairro, classe, escolaridade, estadoCivil, filhos, idadeFilhos, rendaFamiliar`), `fraseAxioma, identity, resumo, resumoDemografico, badges`, listas de atributos comportamentais/demográficos/firmográficos, e os blocos `narrativa, personalidade, axiomas, conhecimento` (obrigatórios) e `consumo, comportamento, psicologia, b2b` (opcionais) | reexportado em `adapters/http/schemas.py`; `response_model` de `routes/personas.py:obter_persona`; montado em `domain/persona_dados.py` |

---

### `pkg/application/geracao/corpus_fala.py`
> Dados puros (sem lógica): corpus de marcadores linguísticos extraídos de transcrições reais (Curitiba 2024), sorteados por `random.choice` em `camada_psicografica.py`. Vive isolado para concentrar a supressão do Sonar `python:S1192`. Repetições numa lista são peso de amostragem, não erro.

| Nome | Linha | Conteúdo | Usado por |
|---|---|---|---|
| `_FILLERS: Dict[str, List[str]]` | 30 | 18 chaves `{faixa}_{gênero}_{escolaridade}` (ex.: `jovem_M_superior`, `senior_F_medio`) com marcadores de hesitação ("né?", "tipo assim", "sei lá"…). | `camada_psicografica.py` (linha 937, perfil de voz) |
| `_HEDGERS: Dict[str, List[str]]` | 51 | 7 chaves `{faixa}_{escolaridade}` (inclui `senior_qualquer`) com atenuadores ("acho que", "pela minha experiência"…). | `camada_psicografica.py` (linha 943) |

Não há funções neste módulo.

---

### `pkg/application/geracao/entrada_do_resumo.py`
> Monta a entrada JSON da etapa Resumo (LLM 5) respeitando um orçamento de 14.000 caracteres sem cortar o JSON no meio. Só os campos que vieram do texto do briefing (`contexto_produto_servico`, `resumo_grupo` do perfil) encolhem: primeiro removendo citações longas entre aspas, depois cortando linhas do fim. Saídas de etapas anteriores nunca são cortadas. Depende só de `json` e `re`.

Constantes: `RESUMO_ENTRADA_MAX_CHARS = 14000` (l. 23), `CAMPOS_DO_BRIEFING` (l. 26), `_LITERAL` (regex de citação com 5+ palavras em aspas retas ou curvas, sem atravessar colchetes, l. 31), `LITERAL_OMITIDO = '"[…]"'`, `LINHAS_OMITIDAS = "[…]"`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_serializar(dump) -> str` | 39 | `json.dumps(ensure_ascii=False, indent=2)`. | nenhum | `montar_entrada_do_resumo` |
| `_tamanho_serializado(texto) -> int` | 43 | Tamanho da string dentro do JSON (com escapes, sem as aspas externas). | nenhum | `_cortar_na_palavra`, `cortar_por_linha` |
| `sem_literais(texto) -> str` | 48 | Substitui cada citação longa por `"[…]"`, mantendo as marcas `[fonte, …]`. | nenhum | `montar_entrada_do_resumo` |
| `_cortar_na_palavra(linha, cota) -> str` | 53 | Encolhe a linha até caber na cota serializada, corta no último espaço e remove marca `[` aberta sem `]`. | nenhum | `cortar_por_linha` |
| `cortar_por_linha(texto, cota) -> str` | 66 | Se já cabe, devolve igual. Senão guarda as primeiras linhas inteiras que cabem + `"\n[…]"`; se nenhuma linha inteira cabe, corta a primeira na palavra e acrescenta ` […]` (ou só `[…]`). | nenhum | `montar_entrada_do_resumo` |
| `montar_entrada_do_resumo(dump, limite=RESUMO_ENTRADA_MAX_CHARS) -> str` | 91 | Serializa; se excede o limite e há campos do briefing no `perfil`, aplica `sem_literais`; se ainda excede, calcula o tamanho fixo (campos zerados) e divide a cota restante igualmente entre os campos, aplicando `cortar_por_linha`. Pode ainda exceder o limite se a parte fixa já for maior (não há corte adicional). | nenhum | `camada_psicografica.py:gerar_resumo_persona` (linha 1368) |

---

### `pkg/application/geracao/progress.py`
> Calcula eventos de progresso SSE por sub-etapa com base em listas de etapas por persona. Define três roteiros: `ETAPAS_PADRAO` (8 sub-etapas: perfis, voz, narrativa, personalidade_axiomas, conhecimento_ignorancia, ancoras_midia, resumo, prompt), `ETAPAS_ARQUIVO` (12, fluxo de geração a partir de arquivo) e `_ETAPAS_SEM_PERFIS` (padrão sem "perfis", para confirmar-preview). Os pesos declarados não entram no percentual (só a posição).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_build_index(etapas) -> dict` | 38 | Indexa cada etapa por chave com `label`, `peso`, `acumulado_antes`, `posicao`, `total`. Executada no import para os três roteiros. | nenhum | nível de módulo (`_INDEX_PADRAO`, `_INDEX_ARQUIVO`, `_INDEX_SEM_PERFIS`) |
| `calcular_progresso(persona_atual, total_personas, sub_etapa_key, persona_nome=None, *, skip_perfis=False, modo_arquivo=False) -> dict` | 58 | Escolhe o roteiro; calcula `etapa_global_atual = persona_atual * n_etapas + posicao` e `progresso = etapa_global/total_etapas*100`, limitado a 99.9. Devolve dict `tipo="progresso"` com `etapa` (`perfis` ou `persona`), labels, contadores e aliases `atual`/`total`. Chave desconhecida usa posição 0 e o próprio nome como label. | nenhum | `persona_generation.py:_emit`, `_worker_persona`, `gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse`; `orquestracao_stream_service.py` (linha 150) |
| `evento_concluido(personas_salvas, total_personas) -> dict` | 136 | Evento final `tipo="concluido"`, 100%, `quantidade = len(personas_salvas)`, mensagem e a lista `personas`. | nenhum | `persona_generation.py` (3 fluxos); `orquestracao_stream_service.py` (linha 180) |

---

### `pkg/application/persona_service.py`
> Casos de uso não-SSE de personas: CRUD sobre a `UnitOfWork` (repositório `u.personas`) e a geração do Briefing (Etapa 1). Sem HTTP nem SQL. Dependências: `GeradorPersonas`/`make_camada`, `llm_usage_context` (`OP_PERSONA_ATTRIBUTES`), entidades e erros de domínio (`Persona`, `PayloadVazio`, `PersonaEmEntrevistaAtiva`, `PersonaNaoEncontrada`).

#### Classe `PersonaService`
Serviço por requisição construído em `dependencies.py:get_persona_service` com `get_uow()`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow: UnitOfWork)` | 27 | Guarda a UoW. | nenhum | `dependencies.py:get_persona_service` |
| `async listar(user_id) -> list[dict]` | 30 | Lista personas do usuário e devolve `p.resumo()` de cada. | DB (leitura) | `routes/personas.py:listar_personas` |
| `async obter(persona_id, user_id) -> dict` | 34 | Busca a persona; `None` → `PersonaNaoEncontrada`. Devolve `p.detalhe()` (contrato `PersonaDetalheResponse`). | DB (leitura) | `routes/personas.py:obter_persona` |
| `async salvar(nome, dados, user_id=None, tenant_id=None) -> dict` | 41 | Cria `Persona` com UUID novo e `criado_em` ISO local, `u.personas.criar` + commit. Devolve `{id, nome, criado_em}`. | DB (escrita) | `routes/personas.py:salvar_persona` |
| `async deletar(persona_id, user_id) -> dict` | 65 | Se a persona participa de pesquisa ativa (`bloqueios_em_pesquisa_ativa`) lança `PersonaEmEntrevistaAtiva` com ids; se o delete não afeta linha lança `PersonaNaoEncontrada`; senão commit. | DB (leitura + escrita) | `routes/personas.py:deletar_persona` |
| `async atualizar_grupo_persona(persona_id, grupo, user_id) -> dict` | 79 | Atualiza o grupo; sem linha afetada → `PersonaNaoEncontrada`; commit. | DB (escrita) | `routes/personas.py:atualizar_grupo_persona` |
| `async bulk_delete(ids, user_id) -> dict` | 88 | Lista vazia → `PayloadVazio`; bloqueio em pesquisa ativa → `PersonaEmEntrevistaAtiva`; senão apaga em massa e devolve `deletadas`. | DB (escrita) | `routes/personas.py:deletar_personas_em_massa` |
| `async bulk_grupo(ids, grupo, user_id) -> dict` | 103 | Lista vazia → `PayloadVazio`; atualiza grupo em massa e devolve `atualizadas`. | DB (escrita) | `routes/personas.py:atualizar_grupo_em_massa` |
| `async por_ids(ids, user_id) -> list[Persona]` | 111 | Busca entidades por ids (para exportação). | DB (leitura) | `routes/personas.py:exportar_personas_em_massa` |
| `async gerar_atributos(quantidade, instrucoes, *, llm, tipo_publico=None, nome_grupo=None, perfil_personas=None, contexto_produto=None) -> dict` | 115 | Etapa 1: cria `GeradorPersonas(make_camada(llm))` e, sob `llm_operation_scope(OP_PERSONA_ATTRIBUTES)`, chama o método privado `_gerar_atributos`. | LLM | `routes/personas.py:gerar_atributos` (`POST /personas/gerar-atributos`) |

---

### `pkg/application/persona_generation.py`
> Geração de personas por streaming SSE (porte async dos geradores de `services/persona.py`): troca threads por `asyncio.Semaphore` + `asyncio.Queue`. Cada worker executa as sub-etapas da persona na `CamadaPsicografica`, emite eventos de progresso numa fila e persiste a persona na SUA própria UoW (`uow_factory`). Dependências: `GeradorPersonas`, `PersonaCountError`, `make_camada`; de `camada_psicografica`: `RandomizationUtil`, `_MOTIVACOES`, `generate_psychological_profile`; `progress`; `llm_usage_context` (OP_PERSONA_*).

Constante: `_SUBETAPAS_PERSONA` (l. 53) = chaves de `ETAPAS_PADRAO` exceto "perfis" (7 sub-etapas), base do progresso agregado. Logger de performance `personas_sinteticas_quali.perf`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `async _timed(label, coro)` | 61 | Aguarda a coroutine e loga o tempo em ms no logger `perf`; propaga exceções (sem log nesse caso). | log | `_worker_persona` (cada LLM, insert e commit) |
| `_sse(data) -> str` | 69 | Formata `data: <json>\n\n` (sem `ensure_ascii`). | nenhum | todos os geradores SSE |
| `_gerar_nome_grupo(instrucoes) -> str` | 73 | Nome de grupo default: sem instruções → `Grupo dd/mm/aaaa HH:MM`; senão as 4 primeiras palavras com mais de 3 letras (até 50 chars) ou `Grupo <30 primeiros chars>`. | nenhum | `gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse` |

#### Classe `PersonaGenerationService`
Orquestra geração, progresso SSE e persistência incremental. Construída em `dependencies.py:get_persona_generation_service` com `get_uow` (fábrica) e `concurrency=settings.personas_concurrency` (default 5).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow_factory, *, concurrency)` | 84 | Guarda a fábrica de UoW e `max(1, concurrency)`. A docstring descreve os argumentos de `_worker_persona`, não do construtor (copiada por engano). | nenhum | `dependencies.py:get_persona_generation_service` |
| `async _worker_persona(i, perfil, total, instrucoes, llm, grupo_final, user_id, queue, *, skip_perfis=False, grupo_id=None, tenant_id=None) -> None` | 104 | Pipeline de UMA persona. Força `llm.model = 'gpt-5.4'` e cria a camada. Sub-etapas, cada uma precedida de `_emit`: **voz** (`camada.perfil_voz`, sem LLM, erro engolido); motivação JTBD sorteada de `_MOTIVACOES`; **narrativa** (`camada.criar_narrativa`); **personalidade_axiomas** (Big Five de `generate_psychological_profile()` + `camada.gerar_personalidade_e_axiomas`); **conhecimento_ignorancia** (`camada.gerar_conhecimento_e_ignorancia`); **ancoras_midia** (`camada.gerar_ancoras_e_hierarquia_midia`); **resumo** (`camada.gerar_resumo_persona`, falha tolerada); **prompt** (`camada.gerar_prompt_simulacao`, template, falha tolerada). Monta `identidade` (metadata v3 + `identity_core`) e `dados_completos`, insere `Persona` e faz commit numa UoW própria. Põe na fila um evento "concluida", um evento interno `{_interno, tipo: resultado, id, nome}` e, em qualquer exceção, um evento `sub_etapa="erro"`. Sempre termina com a sentinela `None`. | LLM (5 chamadas); DB (insert + commit); mutação de `llm.model`; logs; `print` em falhas toleradas | `gerar_personas_sse`, `confirmar_preview_sse` (sequencial), `_run` em `gerar_direto_sse` (concorrente) |
| `_step(etapa)` (aninhada) | 127 | Loga `[worker …] → etapa` no logger `perf`. | log | `_worker_persona` |
| `async _emit(sub_etapa_key)` (aninhada) | 130 | `calcular_progresso(i, total, key, nome, skip_perfis=…)` + `mensagem` legível; põe na fila. | fila | `_worker_persona` |
| `async _drenar_sequencial(task, queue, personas_salvas)` | 338 | Gerador async: consome a fila de um worker até a sentinela; eventos internos `resultado` alimentam `personas_salvas`, os demais saem como `_sse`. Ao final aguarda a task. | nenhum além da fila | `gerar_personas_sse`, `confirmar_preview_sse` |
| `async gerar_personas_sse(quantidade, instrucoes, *, llm, grupo=None, user_id=None, grupo_id=None, contexto_produto=None, tenant_id=None)` | 351 | Fluxo `POST /personas/gerar`: emite progresso "perfis", gera perfis (`_gerar_perfis_basicos` sem `atributos`) sob `OP_PERSONA_PROFILES`; `PersonaCountError` vira evento `tipo="erro"` e encerra. Depois roda um worker por vez (sem concorrência) e emite `evento_concluido`. | LLM; DB (via workers) | `routes/personas.py:gerar_personas_automaticamente` |
| `async gerar_direto_sse(quantidade, instrucoes, *, llm, atributos=None, grupo=None, user_id=None, grupo_id=None, contexto_produto=None, tenant_id=None)` | 380 | Fluxo principal (`POST /personas/gerar-direto` e `GET /personas/gerar-direto/stream`). Força `llm.model = 'gpt-5.4'`, emite "perfis", gera perfis com `atributos` (erro de contagem → evento `erro`). Cria uma fila única e um `Semaphore(min(concurrency, n))`; dispara uma task por perfil. Um único consumidor drena a fila até receber N sentinelas, coletando resultados e reescrevendo `progresso_percentual`/`etapa_global_atual`/`total_etapas` de forma monotônica: começa em `quantidade` (perfis concluídos) e soma 1 por evento de sub-etapa real, sobre `quantidade * 8`, limitado a 99.9. No fim `gather` e `evento_concluido`. O `finally` cancela tasks pendentes (ex.: cliente desconectou). | LLM; DB (via workers); mutação de `llm.model` | `routes/personas.py:gerar_direto`; `routes/personas_gerar_stream.py:stream_gerar_direto` |
| `async _run(idx, perfil)` (aninhada) | 407 | Adquire o semáforo e executa `_worker_persona` com a fila compartilhada. | idem worker | `gerar_direto_sse` |
| `async confirmar_preview_sse(user_id=None, *, llm, tenant_id=None)` | 444 | Fluxo `POST /personas/confirmar-preview`: carrega os previews do usuário (UoW própria); vazio → `PayloadVazio` (lançado só na 1ª iteração do gerador, já dentro do streaming). Usa instruções/grupo do primeiro preview, emite progresso inicial com `skip_perfis=True`, roda os workers em sequência e, ao final, limpa os previews + commit e emite `evento_concluido`. | DB (leitura, escrita, limpeza); LLM | `routes/personas.py:confirmar_preview` |

---

### `pkg/application/gerar_direto_stream_service.py`
> Ponte entre o `EventSource` nativo do browser (GET-only, sem corpo e sem headers) e o fluxo `gerar_direto_sse`. O front faz `POST /personas/gerar-direto/ticket` (autenticado), recebe um ticket JWT HS256 de uso único e o payload fica no Redis por `jti`; depois abre `GET /personas/gerar-direto/stream?ticket=…`. Uso único via `sse_ticket_used:{jti}` neutraliza a reconexão automática do EventSource. Dependências: `PyJWT`, `redis` (async), `domain.errors.TicketInvalido`.

Chaves Redis: `gerar_direto_payload:{jti}` (payload, TTL = `ticket_ttl`) e `sse_ticket_used:{jti}` (marca de uso, TTL = `ticket_ttl + 5`).

#### Classe `GerarDiretoStreamService`
Construída em `dependencies.py:get_gerar_direto_stream_service` com o cliente Redis async, `sse_ticket_secret` e `gerar_direto_ticket_ttl_seconds` (default 120).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(redis_client, *, ticket_secret, ticket_ttl)` | 36 | Guarda cliente, segredo e TTL. | nenhum | `dependencies.py:get_gerar_direto_stream_service` |
| `async emitir(user_id, tenant_id, payload) -> dict` | 47 | Gera `jti` (UUID4), assina JWT HS256 com `sub`, `tenant`, `jti`, `iat`, `exp = now + ttl`, grava o payload JSON no Redis com o mesmo TTL e devolve `{ticket, expires_in}`. | Redis (SET EX) | `routes/personas.py:emitir_ticket_gerar_direto` |
| `async validar_e_carregar(ticket) -> (sub, tenant_id, jti, payload)` | 66 | Decodifica/valida o JWT (erro → `TicketInvalido`); exige `jti`, `sub`, `tenant`. Marca uso único com `SET NX`; se já usado → `TicketInvalido("ticket ja utilizado")`; em `RedisError` faz fail-open. Lê o payload (ausente → `TicketInvalido`), decodifica bytes, apaga a chave e devolve. O `jti` vira o `correlation_id` do uso de LLM. | Redis (SET NX, GET, DEL); log de aviso | `routes/personas_gerar_stream.py:stream_gerar_direto` |

---

### Diagramas

#### 1. Geração direta de personas (briefing → perfis → workers → persistência)

```mermaid
sequenceDiagram
    autonumber
    participant Route as RotaPersonas
    participant PSvc as PersonaService
    participant Gen as PersonaGenerationService
    participant Ger as GeradorPersonas
    participant Cam as CamadaPsicografica
    participant LLM as LLMClient
    participant Sch as schemas_v3
    participant UoW as UnitOfWork

    Note over Route,PSvc: Etapa 1 opcional - POST gerar-atributos
    Route->>PSvc: gerar_atributos(quantidade, instrucoes)
    PSvc->>Ger: _gerar_atributos(...)
    Ger->>LLM: structured(PersonaSchemaV3, temp 0.3)
    LLM-->>Sch: JSON validado como PersonaSchemaV3
    Sch-->>Ger: briefing v3 (fallback minimo se erro)
    Ger->>Ger: _adapter_v3_to_legacy e _normalizar_demograficos
    Ger-->>Route: atributos (categorias + _v3_briefing)

    Note over Route,Gen: Etapa 2 - POST gerar-direto (SSE)
    Route->>Gen: gerar_direto_sse(quantidade, instrucoes, atributos)
    Gen-->>Route: SSE progresso perfis
    Gen->>Ger: _gerar_perfis_basicos(quantidade, atributos)
    loop lote inicial e ate 3 top-ups
        Ger->>LLM: structured(ListaPersonasV3, temp 0.5)
        LLM-->>Sch: valida ListaPersonasV3 (min 1)
        Sch-->>Ger: PersonaIndividualV3 achatada
    end
    alt faltam perfis apos top-ups
        Ger-->>Gen: PersonaCountError
        Gen-->>Route: SSE tipo erro
    else quantidade atingida
        Ger->>Ger: _validar_e_corrigir_perfis e _agregar_metadata
        Ger-->>Gen: perfis corrigidos
        par um worker por perfil limitado pelo Semaphore
            Gen->>Cam: perfil_voz (sem LLM)
            Gen->>Cam: criar_narrativa
            Cam->>LLM: structured(RespostaTimelineV3)
            Gen->>Cam: gerar_personalidade_e_axiomas(big_five)
            Cam->>LLM: structured(PersonalidadeEAxiomasV3)
            Gen->>Cam: gerar_conhecimento_e_ignorancia
            Cam->>LLM: structured(AnaliseConhecimentoEIgnoranciaV3)
            Gen->>Cam: gerar_ancoras_e_hierarquia_midia
            Cam->>LLM: structured(AncorasEHierarquiaMidiaV3)
            Gen->>Cam: gerar_resumo_persona
            Note right of Cam: entrada via montar_entrada_do_resumo (14000 chars)
            Cam->>LLM: structured(GerarResumoV3)
            Gen->>Cam: gerar_prompt_simulacao (template)
            Gen->>UoW: personas.inserir(Persona) e commit (UoW propria)
        end
        Gen-->>Route: SSE tipo concluido com ids salvos
    end
```

#### 2. Caminho de streaming com ticket e agregação de progresso

```mermaid
sequenceDiagram
    autonumber
    participant FE as Browser
    participant Tk as RotaTicket
    participant Stm as RotaStream
    participant GDS as GerarDiretoStreamService
    participant R as Redis
    participant Gen as PersonaGenerationService
    participant Q as asyncio.Queue
    participant W as Workers
    participant P as progress

    FE->>Tk: POST gerar-direto/ticket (Bearer + payload)
    Tk->>GDS: emitir(user_id, tenant_id, payload)
    GDS->>R: SET gerar_direto_payload jti EX ttl
    GDS-->>FE: ticket JWT HS256 e expires_in
    FE->>Stm: EventSource GET gerar-direto/stream?ticket
    Stm->>GDS: validar_e_carregar(ticket)
    GDS->>R: SET sse_ticket_used jti NX
    alt ja usado ou invalido ou payload ausente
        GDS-->>Stm: TicketInvalido
        Stm-->>FE: 401
    else ticket valido
        GDS->>R: GET e DEL payload
        GDS-->>Stm: sub, tenant, jti, payload
        Stm->>Gen: gerar_direto_sse(payload)
        Gen->>P: calcular_progresso(0, n, perfis)
        Gen-->>FE: data progresso perfis
        Gen->>W: create_task por perfil (Semaphore)
        loop cada sub-etapa de cada worker
            W->>P: calcular_progresso(i, n, sub_etapa)
            W->>Q: put evento
            Q-->>Gen: get evento
            Gen->>Gen: etapas_concluidas += 1 e recalcula percentual monotonico
            Gen-->>FE: data progresso
        end
        W->>Q: put resultado interno e sentinela None
        Gen->>P: evento_concluido(personas_salvas, n)
        Gen-->>FE: data concluido
    end
```

#### 3. Reconciliação e correção de perfis (`_gerar_perfis_basicos`)

```mermaid
flowchart TD
    A["_gerar_perfis_basicos(quantidade, atributos)"] --> B["_resolver_tipo_publico (explicito ou inferido)"]
    B --> C["_gerar_lote(quantidade)"]
    C --> D{"LLM lancou excecao?"}
    D -- "sim e retries menor que 3" --> C
    D -- "sim e retries esgotados" --> E["lote vazio"]
    D -- "nao" --> F["_perfil_v3_para_flat em cada persona"]
    E --> G{"perfis menor que quantidade?"}
    F --> G
    G -- "sim e top-ups menor que 3" --> H["_gerar_lote(faltam)"]
    H --> G
    G -- "nao" --> I{"perfis maior que quantidade?"}
    I -- "sim" --> J["truncar"]
    I -- "nao" --> K{"ainda faltam?"}
    J --> K
    K -- "sim" --> L["PersonaCountError"]
    K -- "nao" --> M["_validar_e_corrigir_perfis (round-robin por indice)"]
    M --> N["_agregar_metadata"]
    N --> O["perfis prontos"]
```

---

### Achados relevantes

- **Modelo fixo e mutação de cliente compartilhado**: `_worker_persona` (l. 121) e `gerar_direto_sse` (l. 387) fazem `llm.model = 'gpt-5.4'` no `LLMClient` recebido por injeção, ignorando a configuração e afetando quem mais usar a mesma instância.
- **Código morto**: `GeradorPersonas.gerar_personas`, `_formatar_atributos_para_prompt`, `_montar_bloco_distribuicao`, `_ListaPerfisB2C/B2B`; `BriefingB2C/B2B` importados sem uso; `NarrativaOutput` e `ResumoPersonaOutput` sem uso; `AncorasContextoOutput`/`MapaIgnoranciaOutput`/`HierarquiaMidiaOutput` usados só por `CamadaPsicografica.enriquecer_persona`, que não tem chamador no pacote.
- **Fallback do briefing perde dados**: quando o LLM falha em `_gerar_atributos`, o dict de fallback não tem `metadata`, e `_adapter_v3_to_legacy` lê `nome_grupo`/`resumo_grupo` só de `metadata`, então o nome e o resumo informados viram "Grupo sem nome" e "".
- **`PayloadVazio` em `confirmar_preview_sse`** só é lançado na primeira iteração do gerador async, depois que a resposta SSE já começou; por isso não vira 4xx.
- **`gerar_personas_sse` não repassa `atributos`** para `_gerar_perfis_basicos` (diferente de `gerar_direto_sse`), então não há correção de aderência nesse fluxo.
- A docstring de `PersonaGenerationService.__init__` descreve os parâmetros do worker. A de `GeradorPersonas` aponta para o legado `services/persona`.
- Inconsistências de schema: `EventoTimelineV3.impacto_emotional` (o legado usa `impacto_emocional`); `responsabilidades_profissionais` é `str` em `B2BPersonaV3` e `List[str]` em `PerfilDemograficoB2B`; o campo `MetadataV3.contexto_product_servico` mistura inglês e português.
- Os logs usam `print` em `gerador_personas.py` e nas falhas toleradas do worker, e não o `logging`.

### `pkg/application/geracao/camada_psicografica.py`
> Núcleo de geração "psicográfica" das personas sintéticas: transforma o perfil demográfico (Etapa 2) em narrativa, personalidade/axiomas, conhecimento/ignorância, âncoras/mídia e resumo, via chamadas estruturadas ao LLM, e monta por template (sem LLM) o *system prompt* de simulação que faz a persona falar. Também carrega um caminho legado (questionário/pesquisa → demografia → identidade) que não tem chamador em produção. Dependências: `ports.LLMClient` (`chat` e `structured`), `geracao.corpus_fala` (`_FILLERS`, `_HEDGERS`), `geracao.entrada_do_resumo.montar_entrada_do_resumo`, `geracao.schemas_v3` (modelos Pydantic de saída, importados de forma tardia dentro dos métodos), stdlib `random`/`json`/`os`/`time`/`datetime`.

#### Constantes e catálogos do módulo

| Nome | Linha | Para que serve |
|---|---|---|
| `LLM_TIMEOUT`, `LLM_TEMPERATURE_DEFAULT`, `LLM_MAX_TOKENS`, `LLM_RETRIES` | 30–33 | Defaults de tuning do LLM. **Não são usados neste módulo**; o adaptador `adapters/llm/openai_client.py` declara as próprias cópias (linhas 45–48). |
| `PERGUNTAS_PATH` | 36 | `"perguntas_questionario.json"`, resolvido relativo ao diretório do módulo em `_filtrar_por_categoria`. O arquivo **não existe** em `application/geracao/`, então o catálogo externo sempre fica vazio. |
| `NAO_INFORMADO` | 47 | Sentinela minúscula `"não informado"` de campo ausente: default de `demo.get(...)` e valor detectado pelas tuplas abaixo. Diferente da de `roteiro.py` (capitalizada). |
| `_CIDADE_AUSENTE` | 51 | `("none", NAO_INFORMADO, "brasil", "")`: valores tratados como "sem cidade" (inclui o país, que o LLM às vezes devolve). |
| `_VALOR_AUSENTE` | 53 | Igual ao anterior, sem `"brasil"` (para a classe social). |
| `NIVEL_ALTO` / `NIVEL_MEDIO` / `NIVEL_BAIXO` | 56–58 | Faixas internas devolvidas por `_nivel_ocean`. |
| `LABEL_MEDIA` | 63 | `"Média"`, rótulo exibido nos fallbacks de personalidade/conhecimento. |
| `_ESTILOS_ABSTRACAO` | 66 | Catálogo de 5 estilos de raciocínio/fala (`analitico`, `episodico`, `relacional`, `pragmatico`, `reflexivo`), cada um com `perfis` (chaves `faixa_gênero_escolaridade`), `descricao` e `exemplo` de fala. Consumido por `perfil_voz`. |
| `_MOTIVACOES` | 97 | 19 motivações JTBD (chave → descrição). Usado em `persona_generation.py:152` para sortear a `motivacao_jtbd` (via `RandomizationUtil`), que depois vira o bloco "MOTIVAÇÃO CENTRAL" do prompt. |
| `_PISTAS_POR_CIDADE` | 215 | 13 cidades → bairros/pontos de referência que identificam a cidade sem nomeá-la. Usado por `_cidade_do_lugar`. |
| `_CIDADES_PRINCIPAIS` | 242 | 20 nomes de cidade buscados por menção explícita (precedência sobre as pistas). Usado por `_cidade_do_lugar`. |

#### Classe `RandomizationUtil`
Utilitário de aleatoriedade que re-semeia o `random` global com entropia de relógio/PID antes de sortear.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `ensure_random_seed() -> None` (static) | 124 | Soma tempo em µs, PID, hash do estado atual do `random` e um `randint`, e chama `random.seed(soma % 2**32)`. | Muta o estado global do módulo `random` (afeta qualquer outro consumidor no processo) | `randomize_list_field`, `generate_psychological_profile` |
| `randomize_list_field(field_list) -> str` (classmethod) | 134 | Lista vazia → `""`. Re-semeia; para listas com até 3 itens embaralha uma cópia antes do `choice`, senão `random.choice` direto. | Estado global do `random` | `persona_generation.py:_worker_persona` (sorteio da motivação JTBD) |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `generate_psychological_profile() -> dict` | 146 | Re-semeia e sorteia os 5 traços Big Five como inteiros 1–10; com 30% de chance aplica ±1 (com clamp). Retorna `{"personality": {...}}`. Sem LLM. | Estado global do `random` | `persona_generation.py:_worker_persona` |
| `_normalizar_faixa(idade) -> str` | 158 | Idade → `jovem` (≤34), `adulto` (≤45), `meia_idade` (≤59), `senior`. | nenhum | `perfil_voz` |
| `_normalizar_esc(esc) -> str` | 165 | Escolaridade livre → `pos`/`superior`/`medio`/`fundamental` por substrings. | nenhum | `perfil_voz` |
| `_normalizar_gen(gen) -> str` | 173 | Gênero livre → `M`/`F`/`NB`. ⚠️ `"fem"` não é testado antes de `"masc"`, mas "feminino" não contém "masc", então ok. | nenhum | `perfil_voz` |
| `_read_with_fallback(path, parser)` | 180 | Abre o arquivo tentando `utf-8`, `utf-8-sig`, `latin-1`; devolve `parser(f)`. Relança o último `UnicodeDecodeError`. Outras exceções (ex. `JSONDecodeError`) propagam na 1ª tentativa. | Leitura de disco | `ler_questionario`, `ler_pesquisa` |
| `_cidade_do_lugar(texto) -> str \| None` | 250 | Procura primeiro nome de cidade em `_CIDADES_PRINCIPAIS` (retorna `.title()`), depois pistas em `_PISTAS_POR_CIDADE`. | nenhum | `_inferir_cidade` |
| `_inferir_cidade(ancoras) -> str \| None` | 261 | Percorre `ancoras["lugares_frequentes"]` e devolve a primeira cidade identificada em `nome + contexto`. | nenhum | `enriquecer_persona` |
| `_itens_da_categoria(questionario, categoria) -> list` | 279 | Do questionário (dict com `perguntas` ou lista solta) filtra os itens dict com `categoria` igual. | nenhum | `_filtrar_por_categoria` |
| `_respostas_da_categoria(respostas, perguntas_dict, categoria) -> list` | 296 | Para cada resposta `id → texto`: entra se a pergunta conhecida declara a categoria; se a pergunta é desconhecida, entra por palpite quando o nome da categoria aparece no id ou no texto. | nenhum | `_filtrar_por_categoria` |
| `_geracao_por_idade(idade) -> str` | 340 | `<28` Gen Z, `≤43` Millennial, senão Gen X (cortes fixos). | nenhum | `criar_narrativa` (fallback) |
| `_sub(fonte, chave) -> dict` | 355 | Sub-dict tolerante a `None`/tipo errado; `{}` se ausente. | nenhum | `gerar_prompt_simulacao` |
| `_lista_de(fonte, chave) -> list` | 368 | Lista sem corte, tolerante. | nenhum | `gerar_prompt_simulacao` |
| `_primeiro_texto(fonte, *chaves) -> str` | 375 | Primeiro valor truthy entre chaves alternativas (grafias antigas/novas, ex. `visao_politica`/`dimensao_politica`). | nenhum | `gerar_prompt_simulacao` |
| `_primeiros(fonte, chave, n) -> list` | 392 | Primeiros `n` itens de uma lista, tolerante (limita tamanho do prompt). | nenhum | `gerar_prompt_simulacao` |
| `_texto_ou_lista(valor, n) -> list` | 403 | String não-vazia → `[s]`; lista → cortada em `n`; outro → `[]`. | nenhum | `gerar_prompt_simulacao` |
| `_formatar_itens(lst, fn) -> str` | 416 | Bullets `  • fn(i)` ou `"  (não especificado)"`. | nenhum | `_bloco_ancoras`, `_bloco_conhecimento` |
| `_juntar(items) -> str` | 421 | Junta por vírgula ou `"(não especificado)"`. | nenhum | vários `_bloco_*` |
| `_bloco_opcional(titulo, conteudo) -> str` | 426 | Envelopa em `─── TITULO ───`; conteúdo vazio/branco → `""` (bloco some do prompt). | nenhum | `_secao`, `_bloco_ganhos_dores`, `_bloco_fala`, `_bloco_ancoras`, `gerar_prompt_simulacao` |
| `_secao(titulo, partes) -> str` | 433 | `_bloco_opcional` com as partes unidas por `\n`. | nenhum | vários `_bloco_*` |
| `_nivel_ocean(v)` | 438 | Traço → alto/médio/baixo; escala detectada pelo valor (`>1` = 1–10: ≥7 alto, ≤4 baixo; senão 0–1: ≥0.7 alto, ≤0.3 baixo). `None` → `None`. | nenhum | `_descricao_ocean` |
| `_descricao_ocean(ocean) -> str` | 453 | Linhas "• Traço: nível (valor)" para os 5 traços presentes; display `n/10` ou `0.xx`. | nenhum | `_bloco_personalidade` |
| `_bloco_identidade(identidade_resumo, tensao_central, objetivos_motivacoes) -> str` | 474 | Seção "QUEM VOCÊ É" a partir do resumo (Etapa 11). | nenhum | `gerar_prompt_simulacao` |
| `_bloco_ganhos_dores(ganhos, dores, necessidades) -> str` | 485 | Seção de ganhos/dores/necessidades em bullets. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_b2b(tipo_pub, setor, porte, autoridade, caract, responsabilidades, processo, risco, ambicao) -> str` | 498 | Seção B2B; só aparece se `tipo_pub == "B2B"` **e** houver ao menos `caract_empresa`, `responsabilidades` ou `processo_decisao`. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_valores(visao_mundo, valores, anti, principios, prioridades, politica, intima, estilo_vida) -> str` | 532 | Seção de valores; a guarda olha só 4 dos 8 campos (valores, anti, visão de mundo, política). | nenhum | `gerar_prompt_simulacao` |
| `_bloco_historia(status, eventos, timeline, relacionamentos, geracao, refs, arco, episodio) -> str` | 567 | Seção "SUA HISTÓRIA" (timeline, relacionamentos, arco na categoria, episódio marcante); guarda olha 4 dos 8 campos. | nenhum | `gerar_prompt_simulacao` |
| `_cabecalho_identidade(perfil) -> str` | 616 | Primeira frase "Você é X, N anos, …" com cargo, local (filtrado por `_CIDADE_AUSENTE`), classe (filtrada por `_VALOR_AUSENTE`), renda, escolaridade, estado civil/filhos, e a `frase_axioma`. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_personalidade(ocean, resumo, estilo_com, decisao, schwartz, sintese) -> str` | 665 | Seção de personalidade: OCEAN descrito, tom/qualia (até 4), decisão (risco, paciência, estilo, racionalidade), Schwartz, síntese. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_fala(abstr, fillers, hedgers, expressao_com) -> str` | 699 | Seção "COMO VOCÊ FALA", sempre presente (usa marcadores de ausência). | nenhum | `gerar_prompt_simulacao` |
| `_bloco_ancoras(lugares, objetos, memorias, refs, invisiveis, mania, habito) -> str` | 713 | Seção de âncoras; 4 subseções sempre, 3 extras (v3) só com dado. | nenhum | `gerar_prompt_simulacao` |
| `_topicos_como_texto(topics) -> str` | 745 | Lista de str ou de dict `{topico}` → texto separado por vírgula (decide pelo tipo do 1º item). | nenhum | `_bloco_conhecimento` |
| `_bloco_conhecimento(expert, intermed, pratico, ignorant, domina, nao_sabe, contradicoes, crencas, learning, consc_marca, edu_fin) -> str` | 754 | Seção "O QUE VOCÊ SABE E O QUE NÃO SABE"; some se nada preenchido. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_midia(plat_princ, plats_sec, ctxs_uso, ausencias, resumo_consumo) -> str` | 813 | Seção de consumo de mídia. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_atributos_definidos(atributos_comp) -> str` | 843 | Seção com as tags do briefing (`nome`/`id`: `valor`), apenas itens com valor. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_comportamento(resumo_comportamento, descricao) -> str` | 858 | Seção de comportamento cotidiano; a descrição só entra se diferente do resumo. | nenhum | `gerar_prompt_simulacao` |
| `_bloco_humanizadores(vulnerabilidades, detalhes) -> str` | 868 | Seção "O QUE TE FAZ HUMANO". | nenhum | `gerar_prompt_simulacao` |
| `_detectar_tipo_arquivo(caminho) -> str` | 2625 | Abre em UTF-8: JSON com `respostas`/`perguntas` ou lista de dicts com `categoria` → `"questionario"`; outro JSON, texto livre, arquivo ilegível/inexistente → `"pesquisa"`. | Leitura de disco | **sem chamador** no pacote (só testes, se houver) |

#### Classe `CamadaPsicografica`
Fachada das etapas de geração com LLM. Instanciada por `geracao/__init__.py:make_camada(llm)`; mantém `self.identidade` (último resultado de `construir_identidade_completa`) para os métodos `salvar_*`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(llm)` | 888 | Guarda `_llm`, `model = llm.model` e `identidade = None`. | nenhum | `geracao/__init__.py:make_camada` |
| `_parse_json_response(texto) -> dict` | 893 | Remove cerca markdown ```` ``` ````/`json` e faz `json.loads`; lança `JSONDecodeError` se inválido. | nenhum | `_interpretar_pesquisa_texto`, `_interpretar_pesquisa_json`, `extrair_demografia`, `processar_entrada_pesquisa`, `alinhar_questionario` |
| `gerar_ocean_aleatorio() -> dict` (static) | 916 | 5 traços OCEAN com `random.uniform(0,1)` arredondados a 2 casas (escala 0–1, sem re-seed). | Estado global do `random` | `extrair_personalidade`, `construir_identidade_completa` |
| `perfil_voz(idade, genero, escolaridade, classe_social="") -> dict` | 930 | Normaliza faixa/gênero/escolaridade; busca `fillers` em `_FILLERS[faixa_gen_esc]` (fallback: 1ª chave com prefixo `faixa_gen`, depois lista fixa) e `hedgers` em `_HEDGERS[faixa_esc]` (fallback por prefixo, depois fixa); escolhe o estilo de `_ESTILOS_ABSTRACAO` cujo `perfis` contém a chave exata, senão o 1º com prefixo `faixa_gen`, senão `episodico`. Determinístico, sem LLM. | nenhum | `persona_generation.py:_worker_persona`, `enriquecer_persona` |
| `enriquecer_persona(perfil, tema=None) -> dict` (async) | 967 | Calibração v2 em 4 módulos: `perfil_voz` + 3 chamadas `structured` sequenciais (âncoras T=0.85, ignorância, mídia), cada uma com fallback `{}` em erro. Se o perfil não tem cidade, pede ao LLM para escolher uma e a recupera com `_inferir_cidade`. Retorna `{perfil_voz, ancoras_contexto, mapa_ignorancia, hierarquia_midia, cidade_inferida}`. | LLM (3x); `print` em fallback | **sem chamador** no pacote (substituído pelos métodos v3 "merged") |
| `_safe_structured(prompt_user, system, model_cls, temp=0.85)` (aninhada em `enriquecer_persona`) | 1005 | Chama `self._llm.structured` com system+user e devolve `model_dump()`; qualquer exceção → `print` e `{}`. | LLM | `enriquecer_persona` |
| `gerar_prompt_simulacao(perfil, enriquecimento, tema=None, identidade=None, resumo_persona=None) -> str` | 1107 | Extrai com os acessadores tolerantes (`_sub`, `_primeiros`…) os campos do perfil, calibração, `identity_core` e resumo (com cortes por campo), monta os `_bloco_*` na ordem cabeçalho → identidade → motivação JTBD → ganhos/dores → B2B → personalidade → valores → história → fala → âncoras → conhecimento → mídia → atributos → comportamento → humanizadores → 12 regras de simulação, e junta os não-vazios. Template puro, sem LLM. | nenhum | `persona_generation.py:_worker_persona`; `entrevista_service.py` (reconstrução sem identidade/resumo, linha 137) |
| `gerar_resumo_persona(perfil, identidade, enriquecimento) -> dict` (async) | 1351 | Etapa 11: monta `{perfil, identidade, calibracao}`, serializa via `montar_entrada_do_resumo` e pede ao LLM o dossiê `GerarResumoV3` (T=0.5). Em erro devolve dict com `identity` mínimo e demais campos vazios. | LLM; `print` em fallback | `persona_generation.py:_worker_persona` |
| `ler_questionario(caminho) -> dict` | 1433 | `json.load` via `_read_with_fallback`. | Leitura de disco | **sem chamador** |
| `ler_pesquisa(caminho) -> dict` (async) | 1445 | Tenta JSON: se tem `respostas`/`perguntas` devolve; senão `_interpretar_pesquisa_json`. Se `JSONDecodeError`, relê como texto e chama `_interpretar_pesquisa_texto`. | Disco; LLM | **sem chamador** |
| `_interpretar_pesquisa_texto(texto) -> dict` (async) | 1469 | `llm.chat` (T=0.2) pedindo JSON `{respostas: {p_demografia_1…}, texto_original}`; parse via `_parse_json_response`. | LLM | `ler_pesquisa` |
| `_interpretar_pesquisa_json(dados) -> dict` (async) | 1521 | Idem para JSON não-questionário (embute `dados` também via `repr` Python em `dados_originais`). | LLM | `ler_pesquisa` |
| `extrair_demografia(questionario, completar_campos=True) -> dict` (async) | 1575 | Filtra respostas "Demografia", e com `completar_campos` pede ao LLM (T=0.2) para preencher TODOS os campos inventando o que faltar; sem ele (T=0.0) exige "Não informado". ⚠️ O system prompt diz "NUNCA invente" mesmo no modo de completar. | LLM; leitura de disco (via `_filtrar_por_categoria`) | **sem chamador** |
| `criar_narrativa(perfil) -> dict` (async) | 1705 | Etapa narrativa v3: data atual + perfil em JSON → `structured` `RespostaTimelineV3` (T=0.7) com timeline, arco na categoria e episódio marcante. Fallback: timeline vazia, `status_atual` montado, geração por `_geracao_por_idade`. | LLM; `datetime.now()`; `print` | `persona_generation.py:_worker_persona`, `construir_identidade_completa` |
| `extrair_personalidade(perfil, ocean=None) -> dict` (async) | 1795 | Etapa 5 legada: OCEAN (sorteado se `None`) fixo no prompt; LLM gera `PersonalidadeOutput` (estilo, decisão, Schwartz; T=0.4). Fallback com `LABEL_MEDIA`. | LLM; `random` | `construir_identidade_completa` |
| `extrair_axiomas(perfil, narrativa) -> dict` (async) | 1850 | Etapa 6 legada: coleta `axioma_formado` da timeline e pede `AxiomasOutput` (T=0.3). Fallback usa `frase_axioma` como visão de mundo. | LLM | `construir_identidade_completa` |
| `extrair_conhecimento(perfil) -> dict` (async) | 1908 | Etapa 7 legada: `ConhecimentoOutput` (T=0.2). Fallback vazio com `LABEL_MEDIA`/"Casual". | LLM | `construir_identidade_completa` |
| `gerar_personalidade_e_axiomas(perfil_acc, big_five) -> dict` (async) | 1955 | v3 "merged": perfil acumulado + Big Five 1–10 (imutáveis) → `PersonalidadeEAxiomasV3` (T=0.4) `{personalidade, axiomas}`. Fallback devolve o próprio `big_five` e campos vazios (chaves com grafia nova `dimensao_politica` etc.). | LLM; `print` | `persona_generation.py:_worker_persona` |
| `gerar_conhecimento_e_ignorancia(perfil_acc) -> dict` (async) | 2076 | v3 "merged": `AnaliseConhecimentoEIgnoranciaV3` (T=0.5) `{conhecimento, mapa_ignorancia}`; escolaridade/classe lidas de `perfil_acc["demografia"]` ou da raiz (default `NAO_INFORMADO`). | LLM; `print` | `persona_generation.py:_worker_persona` |
| `gerar_ancoras_e_hierarquia_midia(perfil_acc) -> dict` (async) | 2185 | v3 "merged": `AncorasEHierarquiaMidiaV3` (T=0.8) `{ancoras, hierarquia_midia}`; injeta estado civil, filhos, axioma (da narrativa ou raiz), classe e profissão no prompt. Fallback com estrutura vazia. | LLM; `print` | `persona_generation.py:_worker_persona` |
| `processar_entrada_pesquisa(entrada, identidade_existente=None) -> dict` (async) | 2314 | Sem identidade → `construir_identidade_completa(entrada)`; com identidade → `llm.chat` (T=0.3) pedindo identidade realinhada. Docstring cita parâmetro `completar_campos` inexistente. | LLM | **sem chamador** |
| `alinhar_questionario(questionario, identidade_existente=None) -> dict` (async) | 2362 | Sem identidade devolve o questionário; com, `llm.chat` (T=0.3) para preencher/ajustar respostas. | LLM | **sem chamador** |
| `construir_identidade_completa(perfil) -> dict` (async) | 2407 | Pipeline legado sequencial: `_perfil_para_demografia` → `criar_narrativa` → `gerar_ocean_aleatorio` + `extrair_personalidade` (sobrescreve `ocean_big_five`) → `extrair_axiomas` → `extrair_conhecimento`; monta `{metadata v3.0, identity_core}` e guarda em `self.identidade`. | LLM (4x); `random`; `print`; muta `self.identidade` | `gerador_personas.py:GeradorPersonas.gerar_personas` (que não tem chamador), `processar_entrada_pesquisa` |
| `_perfil_para_demografia(perfil) -> dict` (static) | 2460 | Converte perfil plano no formato `demographics` aninhado (localização com `pais="Brasil"`, socioeconômico, familiar, ganhos/dores/necessidades, campos B2B). | nenhum | `construir_identidade_completa` |
| `_filtrar_por_categoria(questionario, categoria) -> list` | 2501 | Carrega catálogo `PERGUNTAS_PATH` se existir (erros de I/O/JSON engolidos), soma as perguntas locais e junta `_itens_da_categoria` + `_respostas_da_categoria`. | Leitura de disco (opcional) | `extrair_demografia` |
| `salvar_identidade(caminho)` | 2551 | Grava `self.identidade` em JSON; `ValueError` se ainda não construída. | Escrita em disco; `print` | **sem chamador** |
| `salvar_demografia(caminho, demografia=None)` | 2566 | Grava demografia (parâmetro ou de `self.identidade`) com metadata v2.0. `ValueError` se nada disponível. | Escrita em disco; `print` | **sem chamador** |
| `salvar_narrativa(caminho, narrativa=None)` | 2595 | Idem para `narrative_bio`. | Escrita em disco; `print` | **sem chamador** |

#### Diagramas

Pipeline ativo (v3) por persona, orquestrado em `persona_generation.py:_worker_persona` usando esta classe:

```mermaid
flowchart TD
    P["perfil (Etapa 2)"] --> V["perfil_voz (estático: _FILLERS, _HEDGERS, _ESTILOS_ABSTRACAO)"]
    V --> ACC["perfil_acc = perfil + perfil_voz"]
    ACC --> J["RandomizationUtil.randomize_list_field(_MOTIVACOES) - ALEATÓRIO, re-seed por relógio/PID"]
    J --> N["criar_narrativa - LLM 1 structured RespostaTimelineV3 T=0.7"]
    N --> BF["generate_psychological_profile - ALEATÓRIO Big Five 1-10"]
    BF --> PA["gerar_personalidade_e_axiomas - LLM 2 T=0.4"]
    PA --> CI["gerar_conhecimento_e_ignorancia - LLM 3 T=0.5"]
    CI --> AM["gerar_ancoras_e_hierarquia_midia - LLM 4 T=0.8"]
    AM --> ENR["enriquecimento + identity_core"]
    ENR --> RS["gerar_resumo_persona - LLM 5 GerarResumoV3 T=0.5"]
    RS --> PS["gerar_prompt_simulacao (template, sem LLM)"]
    PS --> OUT["prompt_simulacao + dados_completos"]
    N -. "erro" .-> FB["fallback dict vazio em cada etapa LLM"]
```

Montagem do prompt de simulação (sem LLM):

```mermaid
flowchart TD
    IN["perfil, enriquecimento, identidade, resumo_persona"] --> EX["acessadores tolerantes: _sub, _lista_de, _primeiros, _primeiro_texto, _texto_ou_lista"]
    EX --> C1["_cabecalho_identidade"]
    EX --> C2["_bloco_identidade, motivação JTBD, _bloco_ganhos_dores, _bloco_b2b"]
    EX --> C3["_bloco_personalidade (_descricao_ocean, _nivel_ocean), _bloco_valores, _bloco_historia"]
    EX --> C4["_bloco_fala, _bloco_ancoras, _bloco_conhecimento, _bloco_midia"]
    EX --> C5["_bloco_atributos_definidos, _bloco_comportamento, _bloco_humanizadores"]
    C1 --> J["join dos blocos não vazios + 12 regras de simulação"]
    C2 --> J
    C3 --> J
    C4 --> J
    C5 --> J
    J --> S["system prompt da persona"]
```

Caminho legado (sem chamador em produção):

```mermaid
flowchart TD
    A["ler_pesquisa / ler_questionario (_read_with_fallback)"] --> B["_interpretar_pesquisa_texto ou _json - LLM chat"]
    B --> C["extrair_demografia - LLM chat (_filtrar_por_categoria)"]
    D["processar_entrada_pesquisa"] --> E["construir_identidade_completa"]
    E --> F["_perfil_para_demografia"]
    E --> G["criar_narrativa - LLM"]
    E --> H["gerar_ocean_aleatorio (ALEATÓRIO 0-1) + extrair_personalidade - LLM"]
    E --> I["extrair_axiomas - LLM"]
    E --> K["extrair_conhecimento - LLM"]
    E --> L["self.identidade -> salvar_identidade / salvar_demografia / salvar_narrativa (disco)"]
```

---

<a id="parte-4"></a>

## Parte 4 — Grupos, orquestração, uso de LLM, domínio e ports

Escopo: `pkg/application/{grupo_service, grupos_stream_service, orquestracao_service, orquestracao_stream_service, llm_usage_context, __init__}.py`, `pkg/domain/*.py`, `pkg/ports/*.py` e `pkg/__init__.py` (commit e73c36ef). Os chamadores foram levantados por grep em `src/` (testes ignorados). Nas rotas, o prefixo é `/personas` (`main.py:86`).

---

### `pkg/__init__.py`
> Marcador do pacote. Docstring "personas sintéticas qualitativas (arquitetura hexagonal)" e `__version__ = "0.1.0"`. Sem funções.

### `pkg/application/__init__.py`
> Só a docstring "Application: casos de uso que orquestram domínio + ports". Sem código.

---

### `pkg/application/grupo_service.py`
> Casos de uso dos grupos de personas: CRUD com escopo por tenant, a lista de personas de um grupo e a montagem dos dados do grupo que o roteiro da Quali consome. Depende de `domain` (`GrupoPersona`, `GrupoNaoEncontrado`, `PersonaEmEntrevistaAtiva`), `ports.UnitOfWork` e `application.questionario_prompts.DadosDoGrupo`. O `event_bus` (opcional) é o `GruposStreamService`, que avisa o SSE de grupos quando há mudança.

#### Classe `GrupoService`
Serviço sem estado próprio: recebe um `UnitOfWork` já instanciado e, opcionalmente, um `EventBus`. Toda escrita abre a UoW, faz commit e, depois disso, publica a mudança no canal do usuário que fez a ação.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(uow, event_bus=None)` | 20 | Guarda a UoW e o barramento de eventos, que é opcional. | nenhum | `dependencies.py:get_grupo_service` (com `get_uow()` e `get_grupos_stream_service()`) |
| `_publicar(user_id) -> None` | 24 | Se há `event_bus`, chama `publicar_mudanca(user_id)`. Sem barramento, não faz nada. | Redis PUBLISH (via `GruposStreamService`) | `criar`, `atualizar`, `deletar` |
| `listar(tenant_id) -> list[dict]` | 28 | Devolve a projeção read-model dos grupos do tenant (`uow.grupos.listar`). | DB (leitura) | `routes/grupos.py:listar_grupos` (GET `/personas/grupos`) |
| `dados_para_roteiro(grupo_id, tenant_id, *, nome=None) -> DadosDoGrupo` | 32 | Busca o grupo pelo tenant (`obter_do_tenant`). Se o grupo não existe, devolve `DadosDoGrupo(nome=nome)` e não lança erro. Se existe, preenche nome (`label` ou `nome`), resumo (`description`), atributos (via `_atributos_em_texto`), `contexto_produto` (`briefing["contexto"]`) e `tipo_perfil` (`tipo`). | DB (leitura) | `routes/questionarios.py:69` (via fábrica `get_grupo_service_factory`) |
| `listar_personas_grupo(grupo_id) -> list[dict]` | 53 | Lista `Persona.detalhe()` de cada persona do grupo (`uow.personas.por_grupo`). Não filtra por tenant nem por usuário. | DB (leitura) | `routes/grupos.py:listar_personas_grupo` (GET `/personas/grupos/{id}/personas`) |
| `criar(*, label, tipo, user_id, tenant_id, description, tags, attributes, participantes, briefing) -> dict` | 57 | Monta `GrupoPersona` com uuid4 e `criado_em=datetime.now().isoformat()` (sem fuso), persiste, faz commit e publica. Devolve `{id, label, tipo, description, tags or [], participantes, criado_em}`. | DB (INSERT + commit), Redis PUBLISH | `routes/grupos.py:criar_grupo` (POST `/personas/grupos`) |
| `atualizar(grupo_id, tenant_id, user_id, *, label, description, tags, attributes) -> dict` | 97 | Atualiza com escopo por tenant. Se o repositório devolve `None`, lança `GrupoNaoEncontrado` (404). Faz commit, publica e devolve `{id, label, tipo, description, tags, criado_em, atualizado_em}`. O `user_id` só serve para escolher o canal SSE. | DB (UPDATE + commit), Redis PUBLISH | `routes/grupos.py:atualizar_grupo` (PATCH `/personas/grupos/{id}`) |
| `deletar(grupo_id, tenant_id, user_id) -> dict` | 133 | Se o grupo tem entrevistas ativas (`entrevistas_ativas_do_grupo`), lança `PersonaEmEntrevistaAtiva(entrevistas_ativas=...)` (409). Se `grupos.deletar` devolve False, lança `GrupoNaoEncontrado` (404). Caso contrário faz commit, publica e devolve `{"status": "ok"}`. | DB (SELECT + DELETE + commit), Redis PUBLISH | `routes/grupos.py:deletar_grupo` (DELETE, responde 204) |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_atributos_em_texto(attributes) -> Optional[str]` | 153 | Converte os chips do briefing em linhas `rótulo: valor`. Uma lista de dicts `{label, value}` ignora itens sem rótulo ou com valor vazio. Um dict (formato legado) vira `k: v`. Qualquer outra coisa vira JSON. Valor falsy ou resultado vazio dá `None`. | nenhum | `GrupoService.dados_para_roteiro` |

---

### `pkg/application/grupos_stream_service.py`
> SSE da lista de grupos em tempo real, portado de `services/persona_grupos_stream.py`. Implementa de forma estrutural dois ports de `ports/messaging.py`: `TicketStore` (`emitir`/`validar`, com JWT HS256 de uso único) e `EventBus` (`publicar_mudanca`/`stream_eventos`, com Redis Pub/Sub). A implementação concreta desses dois ports fica, portanto, na camada application e não em `adapters/`. Depende de `jwt` (PyJWT), `redis.exceptions.RedisError`, `domain.errors.TicketInvalido` e `ports.UnitOfWork`.

#### Classe `GruposStreamService`
Recebe o cliente Redis async, uma fábrica de UoW, o segredo do ticket, o TTL e o intervalo de heartbeat. O canal de push é por usuário (`personas_grupos:{user_id}`), mas o snapshot enviado é da lista do tenant inteiro.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(redis_client, uow_factory, *, ticket_secret, ticket_ttl, heartbeat)` | 31 | Guarda as dependências e os parâmetros. | nenhum | `dependencies.py:get_grupos_stream_service` (settings `sse_ticket_secret`, `sse_ticket_ttl_seconds`, `sse_heartbeat_interval_seconds`) |
| `emitir(user_id, tab_id=None, *, tenant_id) -> dict` | 48 | Assina um JWT HS256 com `sub`, `tenant`, `jti` (uuid4), `tab`, `iat` e `exp = now + ttl`. Devolve `{ticket, expires_in}`. O `tenant_id` é obrigatório porque o `EventSource` não envia headers, então o ticket é a única fonte de escopo do stream. | nenhum (CPU) | `routes/grupos.py:emitir_ticket_stream_grupos` (POST `/personas/grupos/stream/ticket`) |
| `_reservar_uso(jti) -> bool` | 67 | Faz `SET sse_ticket_used:{jti} 1 NX EX ttl+5`. Devolve False se o ticket já tinha sido usado. É fail-open: se o Redis falha, devolve True e registra um warning. A chave e o TTL não podem mudar entre deploys. | Redis SET NX | `validar` |
| `validar(ticket) -> tuple[str, str]` | 84 | Decodifica o JWT. Lança `TicketInvalido` em três casos: assinatura ou expiração inválida, ausência de `jti`, `sub` ou `tenant`, e ticket já usado. Devolve `(sub, tenant)`. | Redis (via `_reservar_uso`) | `routes/personas_grupos_stream.py:25` (GET `/personas/grupos/stream`) |
| `publicar_mudanca(user_id) -> None` | 108 | Faz `PUBLISH personas_grupos:{user_id} "changed"`. Um `RedisError` só gera log de warning e não é propagado. | Redis PUBLISH | `GrupoService._publicar` |
| `stream_eventos(user_id, tenant_id, request) -> AsyncGenerator[str]` | 114 | Primeiro emite o snapshot (`uow.grupos.listar(tenant_id)`) como `data: <json>`. Depois assina o canal e entra em laço até o cliente desconectar. Cada mensagem recebida dispara um novo snapshot do banco; um timeout (heartbeat) gera `: ping`. Num `RedisError` ele assina de novo e emite um ping. No `finally` faz unsubscribe e aclose (best-effort). | Redis SUBSCRIBE/GET_MESSAGE, DB (leitura por evento) | `routes/personas_grupos_stream.py:27` |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_formatar_evento(snapshot) -> str` | 26 | Serializa o snapshot como frame SSE (`data: ...\n\n`), com `ensure_ascii=False` e `default=str`. | nenhum | `stream_eventos` |

---

### `pkg/application/orquestracao_service.py`
> Orquestração assíncrona da geração de personas. O disparo publica o pedido na fila SQS, o status é lido do JobStore no Redis (as lambdas escrevem nele) e o callback interno da lambda persiste no Postgres as personas concluídas. Depende de `ports.messaging.{OrchestrationQueue, JobStore}`, `ports.UnitOfWork` e `domain.Persona`.

#### Classe `OrquestracaoService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(queue, job_store, uow_factory)` | 36 | Guarda a fila, o job store e a fábrica de UoW. | nenhum | `dependencies.py:get_orquestracao_service` (`build_orchestration_queue()`, `RedisJobStore(get_redis_async_client())`, `get_uow`) |
| `solicitar(*, quantidade, instrucoes, grupo, grupo_id, atributos, contexto_produto, user_id) -> str` | 46 | Gera `job_id` (uuid4), envia o payload com todos os campos à fila e devolve o `job_id`. Não valida a quantidade (a rota já faz isso). Os erros da fila (`FilaNaoConfigurada`/`FalhaAoPublicar`) propagam. | SQS SendMessage | `routes/orquestracao.py:58` (POST `/personas/orquestracao`, responde 202) |
| `status(job_id) -> Optional[dict]` | 72 | Repassa para `job_store.buscar_status`. | Redis (leitura) | `routes/orquestracao.py:77` (GET `/{job_id}/status`) e `:103` (pré-checagem do stream) |
| `persistir(job_id) -> int` | 75 | Callback idempotente pela flag: se o meta já está `persistido`, devolve 0. Lê `grupo`, `grupo_id` e `user_id` do meta e converte `""` em `None` (`_ou_nulo`). Insere uma `Persona` para cada `dados_completos` concluído, com uuid4 novo e o nome tirado de `perfil_basico.nome_completo` (ou "Persona sem nome"). Faz um commit e depois `marcar_persistido`. Devolve o total inserido. | Redis (HGETALL e HSET), DB (INSERT + commit) | `routes/interno.py:30` (POST `/personas/interno/orquestracao/{job_id}/concluido`) |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_ou_nulo(valor) -> Optional[str]` | 20 | Converte `""` em `None`. O Redis não tem nulo, e a string vazia em `grupo_id` violava a FK `grupos_persona`. | nenhum | `OrquestracaoService.persistir` |

---

### `pkg/application/orquestracao_stream_service.py`
> SSE do job de orquestração. Lê o estado do job no Redis por polling (as lambdas gravam com `HSET`, sem pub/sub) e o traduz no mesmo contrato de eventos do `gerar_direto_sse`, reutilizando `ETAPAS_PADRAO`, `calcular_progresso` e `evento_concluido` de `application/geracao/progress.py`. Constantes: `_SUBETAPAS` (as etapas sem "perfis"), `_ETAPAS_POR_PERSONA = len(ETAPAS_PADRAO)` e `_STATUS_TERMINAIS_JOB = {"concluido", "persistido"}`.

#### Classe `OrquestracaoStreamService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(job_store, *, poll_seconds=2.0)` | 68 | Guarda o job store e o intervalo de polling. | nenhum | `dependencies.py:get_orquestracao_stream_service` (`RedisJobStore`, `orquestracao_stream_poll_seconds`) |
| `stream(job_id) -> AsyncGenerator[str]` | 72 | Laço de polling. Se o status vira `None` (TTL de 24h expirou), emite um evento `erro` e encerra. Se o meta está `erro`, emite `erro` com `mensagem_erro` e encerra. Quando a assinatura de estado muda, emite um evento de progresso. Quando `_terminou`, emite o evento terminal e encerra. Entre iterações faz `asyncio.sleep(poll)`. | Redis (leitura a cada tick) | `routes/orquestracao.py:110` (GET `/{job_id}/stream`, via `sse_response`) |
| `_assinatura(meta_status, personas) -> str` | 120 | Monta a string `meta|status:sub_etapa|...`, usada para deduplicar eventos. | nenhum | `stream` |
| `_terminou(status, meta_status, personas, total) -> bool` | 127 | Retorna True em três casos: o meta é terminal; `pendentes <= 0` (aceita negativo porque o HINCRBY não tem clamp); ou todas as personas estão em `concluido`/`erro` e `len == total`. | nenhum | `stream` |
| `_evento_progresso(personas, total) -> Optional[dict]` | 141 | Com `total <= 0`, devolve `None`. Senão calcula `etapas_concluidas = total + soma das subetapas` (a fase "perfis" já conta como feita) e chama `calcular_progresso` para a persona em foco. Sobrescreve `progresso_percentual` (limitado a 99.9), `etapa_global_atual` e `total_etapas`. | nenhum | `stream` |
| `_persona_em_foco(personas) -> tuple[int, dict]` | 164 | Escolhe a primeira persona ainda não terminada, para o rótulo ficar estável. Se todas terminaram, pega a última. Lista vazia dá `(0, {})`. | nenhum | `_evento_progresso` |
| `_evento_terminal(personas, total) -> dict` | 177 | Monta `evento_concluido` com as personas concluídas e acrescenta `falhas` (ROLL-17). Se houve falhas, troca a `mensagem` por "X de N personas geradas — F falharam." | nenhum | `stream` |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sse(data) -> str` | 38 | Serializa o dict como frame SSE `data: ...`. | nenhum | `OrquestracaoStreamService.stream` |
| `_subetapas_concluidas(persona) -> int` | 42 | Persona `concluido` ou `erro` conta como todas as subetapas. `pendente` conta 0. Em andamento, conta o índice de `sub_etapa` + 1; sem `sub_etapa` conhecida, conta 0. | nenhum | `OrquestracaoStreamService._evento_progresso` |

---

### `pkg/application/llm_usage_context.py`
> Contexto imutável de medição das chamadas LLM, guardado em `ContextVar`s. Define a taxonomia estável de `operation` (RN-001), que vai para `llm_usage_events.operation` no api-app: 7 valores `persona_*` e 5 `quali_*`, reunidos em `OPERACOES_CONHECIDAS` (12 itens). Expõe escopos para abrir a identidade da geração e a operação, e o snapshot `LLMCallContext` que o adapter LLM lê ao publicar o consumo. Depende de `ports.llm.LLMCallContext`.

#### Classe `GenerationUsageContext` (dataclass frozen)

| Campo | Tipo | Observação |
|---|---|---|
| `tenant_id` | str | Tenant autenticado |
| `user_id` | str | Usuário autenticado |
| `correlation_id` | str | Agrega o custo de uma geração (id do ticket SSE, `entrevista_id` ou uuid4) |

ContextVars do módulo: `generation_usage_context` (default `None`) e `llm_operation` (default `None`).

Constantes `OP_*` e onde são usadas:

| Constante | Usada em |
|---|---|
| `OP_PERSONA_ATTRIBUTES` | `persona_service.py:128` |
| `OP_PERSONA_PROFILES` | `persona_generation.py:360`, `:395` |
| `OP_PERSONA_NARRATIVE`, `OP_PERSONA_PERSONALITY_AXIOMS`, `OP_PERSONA_KNOWLEDGE_IGNORANCE`, `OP_PERSONA_ANCHORS_MEDIA`, `OP_PERSONA_SUMMARY` | `persona_generation.py:159/170/183/196/233` |
| `OP_QUALI_QUESTIONNAIRE` | `questionario_service.py:97`, `:115` |
| `OP_QUALI_INTERVIEW_PERSONA` | `entrevista_service.py:251` |
| `OP_QUALI_SYNTHESIS_BLOCK`, `_QUESTION`, `_OVERALL` | `sintese_service.py:126/149/265` |
| `OPERACOES_CONHECIDAS` | só testes (`tests/unit/test_taxonomia_operacoes.py`) |

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `generation_usage_scope(tenant_id, user_id, correlation_id)` (contextmanager) | 64 | Faz `set` de um `GenerationUsageContext` na ContextVar e, no `finally`, `reset` para restaurar o valor anterior. | ContextVar | `routes/personas.py:148`, `:169`; `routes/questionarios.py:89`; `routes/entrevistas.py:149`; `stream_com_escopo_de_uso` |
| `llm_operation_scope(operation)` (contextmanager) | 91 | Define a operação lógica dentro do bloco e a restaura ao sair. | ContextVar | `persona_service.py`, `persona_generation.py`, `questionario_service.py`, `entrevista_service.py`, `sintese_service.py` (ver tabela acima) |
| `get_llm_call_context() -> LLMCallContext \| None` | 107 | Devolve um snapshot imutável que combina identidade e operação. Se falta uma das duas, devolve `None`. | nenhum (lê ContextVars) | `adapters/llm/openai_client.py:223` (com `None`, registra o descarte `contexto_ausente`) |
| `stream_com_escopo_de_uso(agen, *, tenant_id, user_id, correlation_id) -> AsyncGenerator` | 128 | Envolve um generator SSE e reabre `generation_usage_scope` a cada `__anext__`. Isso é necessário porque `adapters/http/sse.py` roda cada passo numa task nova via `ensure_future`, e a task copia o contexto do momento em que é criada. O `yield` fica fora do escopo. | ContextVar | `routes/personas_gerar_stream.py:51`; `routes/personas.py:204/235/264`; `routes/entrevistas.py:170/198/255` |

---

### `pkg/domain/__init__.py`
> Fachada do domínio. Reexporta entidades, constantes de status, `validar_quantidade`, os erros e quatro helpers de `persona_dados` (`normalize_ocean`, `perfil_detalhe`, `resumo_fields`, `safe_json_load`). Não reexporta `TicketDeOutroJob`, `FilaNaoConfigurada` nem `FalhaAoPublicar`, que são importados direto de `domain.errors`. Sem funções.

---

### `pkg/domain/entities.py`
> Entidades de domínio como dataclasses puras (`frozen=True, slots=True`), sem ORM nem HTTP. O JSON rico de uma persona fica em `Persona.dados` e é interpretado por `persona_dados`. Constantes: `MAX_PERSONAS_POR_REQUISICAO = 20`, `STATUS_PROCESSANDO="processando"`, `STATUS_CONCLUIDO="concluido"` e `STATUS_ERRO="erro"`.

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `validar_quantidade(quantidade, *, maximo=20) -> int` | 20 | Exige um `int` entre 1 e `maximo`. Caso contrário lança `QuantidadeInvalida` (400). | nenhum | Nenhum chamador em `src/`, só testes. `routes/personas.py:61` tem seu próprio `_validar_quantidade` e `routes/orquestracao.py:53` repete a regra com `HTTPException` 400. |

#### Classe `Persona`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `resumo() -> dict` | 41 | Contrato de listagem: `resumo_fields(dados, id_, nome, criado_em, grupo)`. | nenhum | `application/persona_service.py:32` |
| `detalhe() -> dict` | 47 | Contrato `PersonaDetalheResponse`: `perfil_detalhe(dados, id_, nome, grupo)`. | nenhum | `application/persona_service.py:39`, `application/grupo_service.py:55` |

Campos: `id`, `nome`, `criado_em`, `dados` (dict, default `{}`), `grupo`, `grupo_id`, `prompt_simulacao`, `user_id`, `tenant_id`.

#### Dataclasses sem métodos

| Classe | Linha | Campos |
|---|---|---|
| `GrupoPersona` | 55 | `id`, `label`, `tipo`, `user_id`, `criado_em` (obrigatórios); `description`, `tags: list`, `attributes: dict`, `participantes: int`, `briefing: dict`, `tenant_id`, `atualizado_em` |
| `Entrevista` | 77 | `id`, `nome`, `arquivo_path`, `status`, `criado_em`, `total_personas=0`, `processadas=0`, `roteiro: dict`, `objetivo`, `user_id`, `tenant_id`, `deletado_em` |
| `RespostaEntrevista` | 93 | `id`, `entrevista_id`, `persona_id`, `bloco`, `pergunta`, `resposta`, `criado_em` |
| `SinteseEntrevista` | 104 | `id`, `entrevista_id`, `bloco`, `sintese`, `citacoes: list`, `criado_em` |
| `SintesePergunta` | 114 | `id`, `entrevista_id`, `bloco`, `pergunta`, `sintese`, `criado_em` |
| `SinteseGeral` | 124 | `id`, `entrevista_id`, `payload: dict`, `criado_em` |
| `EntrevistaPersonaStatus` | 132 | `id`, `entrevista_id`, `persona_id`, `persona_nome`, `status`, `iniciado_em`, `concluido_em`, `erro` |
| `PreviewPersona` | 144 | `id`, `perfil: dict` (default `{}`), `criado_em`, `instrucoes`, `grupo`, `user_id`, `tenant_id` |

---

### `pkg/domain/errors.py`
> Hierarquia de erros de negócio. A camada HTTP (`adapters/http/error_handlers.py`) traduz cada um para um status code. A docstring do módulo traz o mesmo mapa que o handler aplica.

#### Classes de erro

| Classe | Linha | Base | HTTP | Lançado por (src) |
|---|---|---|---|---|
| `DomainError` | 22 | `Exception` | 400 (fallback do handler para tipo não mapeado) | (base) |
| `PersonaNaoEncontrada` | 26 | DomainError | 404 | `persona_service.py:38/75/84` |
| `GrupoNaoEncontrado` | 30 | DomainError | 404 | `grupo_service.py:120/147` |
| `EntrevistaNaoEncontrada` | 34 | DomainError | 404 | `entrevista_service.py` (732, 813, 877, 948, 975, 993, 1001, 1026, 1052) |
| `PreviewNaoEncontrado` | 38 | DomainError | 404 | `preview_service.py:63/70` |
| `QuantidadeInvalida` | 42 | DomainError | 400 | `entities.py:validar_quantidade` (sem chamador em src) |
| `PayloadVazio` | 46 | DomainError | 400 | `entrevista_service.py:531/1020`, `persona_generation.py:450`, `persona_service.py:90/105` |
| `RoteiroVazio` | 50 | DomainError | 422 | `entrevista_service.py:535` |
| `ProviderNaoConfigurado` | 54 | DomainError | 422 | `adapters/llm/openai_client.py:485/487/489/509` |
| `RegraDominio` | 58 | DomainError | 422 | nenhum lançamento em src |
| `TenantNaoResolvido` | 62 | DomainError | 500 | `adapters/persistence/repositories.py:126/428` |
| `TicketInvalido` | 77 | DomainError | 401 | `grupos_stream_service.py:93/99/102`, `gerar_direto_stream_service.py:75/80/93/97`, `job_ticket_service.py:58/63` |
| `TicketDeOutroJob` | 81 | DomainError | 403 | `job_ticket_service.py:66` |
| `DependenciaIndisponivel` | 90 | DomainError | 503 | nenhum lançamento em src |
| `FilaNaoConfigurada` | 94 | DomainError | 503 | `adapters/messaging/sqs_queue.py:67/87` |
| `FalhaAoPublicar` | 104 | DomainError | 502 | `adapters/messaging/sqs_queue.py:91` |
| `PersonaEmEntrevistaAtiva` | 112 | DomainError | 409 (corpo `detail` em dict) | `grupo_service.py:139`, `persona_service.py:69/94` |

#### Classe `PersonaEmEntrevistaAtiva`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(personas_bloqueadas=None, entrevistas_ativas=None, message=None)` | 118 | Guarda as listas (vazias por padrão) e a mensagem (default "persona(s) em pesquisa ativa"). O handler lê esses campos para montar o corpo do 409. | nenhum | ver "Lançado por" acima |

---

### `pkg/domain/persona_dados.py`
> Interpretação defensiva do JSON `dados` de uma persona, portada verbatim de `db.py` do serviço original. Monta o resumo de listagem e a ficha de detalhe (contrato `PersonaDetalheResponse`). Inclui saneamento do byte NUL (o Postgres o recusa), title-case PT-BR e helpers da migração de acentuação. Aceita os dois formatos: o v3 (`identidade_completa.identity_core`) e o achatado; quando os dois existem, vale o achatado. Só depende de `json`, `logging` e `unicodedata`. Constantes: `_NUL`, `_TITULO_MINUSCULAS`, `_DEMOGRAFICOS_FIXOS` e `_FIRMOGRAFICOS_FIXOS` (as duas últimas normalizadas via `strip_diacritics`).

#### Funções do módulo

| Função | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `strip_diacritics(texto) -> str` | 18 | Forma canônica do texto: NFD sem marcas, minúsculo, `_` vira espaço e espaços repetidos são colapsados. | nenhum | `mesmo_texto`, `_atributos_customizados_frontend`, montagem de `_DEMOGRAFICOS_FIXOS`/`_FIRMOGRAFICOS_FIXOS`; `scripts/migrations/reaccent_comportamentais.py` |
| `mesmo_texto(a, b) -> bool` | 27 | Verifica se `a` e `b` são as mesmas palavras ignorando acento, caixa e `_`. Funciona como guarda contra alucinação na re-acentuação. | nenhum | só `scripts/migrations/reaccent_comportamentais.py` (nada em src) |
| `remapear_comportamentais(atributos, mapa) -> tuple[list, bool]` | 33 | Aplica `mapa` aos campos `nome`/`valor` de cada item sem mutar a entrada e devolve `(nova_lista, mudou)`. Entrada que não é lista volta como veio, com False. | nenhum | só `scripts/migrations/reaccent_comportamentais.py` |
| `safe_json_load(value)` | 57 | Faz `json.loads` tolerante: vazio ou JSON inválido devolve `None`, com log de warning no caso inválido. | log | `adapters/persistence/mappers.py` (56, 97, 99, 133, 186, 213), `adapters/persistence/repositories.py` (1069, 1113, 1184), `application/entrevista_service.py` (353, 831, 888) |
| `sem_nul(valor)` | 74 | Remove `\x00` de strings, recursivamente em dict, list e tuple. O que já está limpo volta sem cópia. O saneamento acontece depois do decode do JSON. | nenhum | `adapters/llm/openai_client.py` (96, 110, 341), `adapters/persistence/mappers.py` (71–151), `adapters/persistence/repositories.py` (784, 785) |
| `tem_nul(valor) -> bool` | 102 | Varre a estrutura atrás de NUL com curto-circuito e sem alocar. | nenhum | `adapters/llm/openai_client.py:94` |
| `titlecase_ptbr(texto) -> str` | 129 | Title-case PT-BR: artigos e preposições (`_TITULO_MINUSCULAS`) ficam em minúsculo, exceto na primeira palavra. É idempotente. | nenhum | `atributos_comportamentais_frontend`, `_atributos_customizados_frontend` |
| `normalize_ocean(value) -> float` | 147 | Normaliza o score OCEAN: `None` ou inválido dá 0.5, valor acima de 1 é dividido por 10 (arredondado em 2 casas), o resto passa como está. | nenhum | `_bloco_personalidade` |
| `resumo_fields(dados, *, id_, nome, criado_em, grupo) -> dict` | 163 | Monta o resumo de listagem: id, nome, grupo/clusterId, gênero/sexo, idade, ocupação/profissão, cidade, bairro, estado civil, filhos, classe e escolaridade. Usa fallbacks entre `demografia` (ou `identity_core.demographics`) e `perfil_basico`. | nenhum | `Persona.resumo` |
| `_topics_to_strings(raw)` | 200 | Converte `[{topico}]` (formato v3) em `[str]`. Vazio dá `None`; o resto passa sem mudança. | nenhum | `_bloco_conhecimento` |
| `atributos_comportamentais_frontend(dados) -> list \| None` | 209 | Extrai pares `{nome, valor}` de `dados.atributos_comportamentais`, com fallback para `perfil_basico`. `nome` recebe title-case e `valor` vai para sentence case, ambos com `_` trocado por espaço. Só entram itens completos; vazio dá `None`. | nenhum | `perfil_detalhe`; `application/entrevista_service.py:358/836` |
| `_atributos_customizados_frontend(dados, chave, fixos) -> list \| None` | 259 | Base comum de demográficos e firmográficos. `nome` recebe title-case, `valor` fica intacto, e itens cujo nome normalizado colide com um rótulo fixo da ficha são descartados. | nenhum | `atributos_demograficos_frontend`, `atributos_firmograficos_frontend` |
| `atributos_demograficos_frontend(dados)` | 285 | Aplica a base acima a `atributos_demograficos`, deduplicando contra `_DEMOGRAFICOS_FIXOS`. | nenhum | `perfil_detalhe`; `entrevista_service.py:359/837` |
| `atributos_firmograficos_frontend(dados)` | 292 | Aplica a base acima a `atributos_firmograficos`, deduplicando contra `_FIRMOGRAFICOS_FIXOS`. | nenhum | `perfil_detalhe`; `entrevista_service.py:360/838` |
| `_lista_ou_texto(valor) -> str \| None` | 299 | Lista vira itens truthy unidos por `"; "`. String não vazia volta igual. Qualquer outro valor dá `None`. | nenhum | `perfil_detalhe` (vulnerabilidades, detalhes humanizadores) |
| `_responsabilidades_texto(valor)` | 312 | Igual à anterior, mas no ramo que não é lista devolve `valor or None`, então um número sobrevive. A diferença está congelada nos goldens. | nenhum | `_bloco_b2b` |
| `_timeline_contrato(narrativa_src) -> list` | 325 | Converte a timeline para camelCase (`ano`, `eventoTipo`, `descricao`, `impacto`) e descarta itens que não são dict. | nenhum | `_bloco_narrativa` |
| `_relacionamentos_contrato(narrativa_src) -> list` | 339 | Extrai `{nome, relacao, dinamica}` dos relacionamentos importantes. | nenhum | `_bloco_narrativa` |
| `_bloco_b2b(dados, demo, perfil_basico) -> dict \| None` | 352 | Só monta o bloco se `tipo_publico.strip().upper() == "B2B"` e houver ao menos um campo firmográfico preenchido. | nenhum | `perfil_detalhe` |
| `_bloco_comportamento(demo, perfil_basico, resumo_persona)` | 384 | Monta ganhos, dores, necessidades e resumo. Devolve `None` se os quatro estão vazios; tipos que não são lista viram `[]`. | nenhum | `perfil_detalhe` |
| `_bloco_psicologia(resumo_persona, vuln_str)` | 401 | Monta tensão central, objetivos e vulnerabilidades. Devolve `None` se os três estão vazios. | nenhum | `perfil_detalhe` |
| `_badges(dados) -> list \| None` | 414 | Lista só o `valor` dos atributos comportamentais. | nenhum | `perfil_detalhe` |
| `_bloco_narrativa(narrativa_src, resumo_persona, dh_str) -> dict` | 425 | Monta resumo, expressão, detalhes humanizadores, status atual, timeline, relacionamentos, geração e referências culturais. | nenhum | `perfil_detalhe` |
| `_bloco_personalidade(personalidade_src, resumo_persona) -> dict` | 439 | Monta os 5 traços OCEAN normalizados, resumo, tom base, estilo de decisão, tolerância a risco, racionalidade, comunicação e valores Schwartz. | nenhum | `perfil_detalhe` |
| `_bloco_axiomas(axiomas_src) -> dict` | 464 | Monta visão de mundo, valores centrais, anti-valores, princípios éticos e prioridades. `resumo` é sempre `None`. | nenhum | `perfil_detalhe` |
| `_bloco_conhecimento(conhecimento_src) -> dict` | 475 | Monta tópicos expert/intermediário/ignorante, velocidade de aprendizado e consciência de marca. `pontos` é sempre `[]`. | nenhum | `perfil_detalhe` |
| `_bloco_identificacao(*, id_, nome, grupo, demo, socio, loc, familia, perfil_basico, resumo_persona, narrativa_src) -> dict` | 486 | Monta os campos de topo da ficha, cada um com sua cadeia de fontes. A precedência é congelada nos goldens: `profissao` e `cargo` invertem a ordem. `idadeFilhos` é sempre `None`. | nenhum | `perfil_detalhe` |
| `_fontes_da_ficha(dados) -> dict` | 531 | Resolve os subdicionários (`demo`, `socio`, `loc`, `familia`, `perfil_basico`, `resumo_persona`, `narrativa_src`, `personalidade_src`, `axiomas_src`, `conhecimento_src`), garantindo que todos sejam dict. | nenhum | `perfil_detalhe` |
| `perfil_detalhe(dados, *, id_, nome, grupo) -> dict` | 558 | Monta a ficha completa: identificação, badges, atributos (comportamentais, demográficos e firmográficos), narrativa, personalidade, axiomas, conhecimento, consumo, comportamento, psicologia e b2b. `dados` que não é dict é tratado como `{}`. | nenhum | `Persona.detalhe` |

---

### `pkg/ports/__init__.py`
> Reexporta `LLMClient`, `LLMCallContext`, `LLMUsage`, `LLMUsageSink`, os repositórios (`Persona/Grupo/Preview/Entrevista/Setting/SinteseRepository`, `UserDirectory`) e `UnitOfWork`. Os ports de mensageria são importados direto de `ports.messaging`. Sem funções.

### `pkg/ports/llm.py`
> Contrato do cliente LLM (OpenAI ou Azure, Chat ou Responses API) e do destino dos eventos de consumo. Não depende de framework: o structured output é tipado por um TypeVar, sem pydantic no port. Alias `Messages = list[dict[str, Any]]`. Constantes `MOTIVO_*` (`circuito_aberto`, `erro_de_rede`, `rejeitado_4xx`, `erro_5xx`, `excecao`, `contexto_ausente`, `usage_ausente`, `contagem_de_tokens_ausente`): são as chaves de contador e o valor do campo `motivo` no log `usage_event_lost`, e não devem ser renomeadas.

#### Dataclasses (frozen)

| Classe | Linha | Campos |
|---|---|---|
| `LLMCallContext` | 34 | `tenant_id`, `user_id`, `correlation_id`, `operation` |
| `LLMUsage` | 44 | `event_key`, `provider_response_id`, `provider`, `model`, `input_tokens`, `output_tokens`, `cached_tokens`, `cache_write_tokens`, `reasoning_tokens`, `total_tokens`, `occurred_at: datetime` |

#### Protocol `LLMUsageSink` (`@runtime_checkable`), implementado por `adapters/usage/api_app_usage_client.py:ApiAppUsageClient`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `publish(context, usage) -> None` (async) | 64 | Publica um evento de consumo. | HTTP (api-app) na implementação | Chamado por `adapters/llm/openai_client.py:301`. Implementação: `ApiAppUsageClient.publish` (`api_app_usage_client.py:199`) |
| `registrar_descarte(motivo, *, correlation_id="", operation="", detalhe="") -> None` | 68 | Contabiliza um evento perdido antes de ser publicado (por exemplo, sem contexto de medição). | contador + log | Chamado por `openai_client.py:197`. Implementação: `ApiAppUsageClient.registrar_descarte` (`:141`) |

#### Protocol `LLMClient` (`@runtime_checkable`), implementado por `adapters/llm/openai_client.py:OpenAILLMClient`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| atributo `model: str` | 89 | Nome do modelo ou deployment. | n/a | `OpenAILLMClient` (construído por `get_llm_client`, `openai_client.py:461`, via `dependencies.get_llm`) |
| `chat(messages, *, temperature, max_tokens, json_mode=False, retries=3) -> str` (async) | 91 | Completion de texto. | LLM (HTTP) | Chamado por `sintese_service.py:150`, `entrevista_service.py:252`, `geracao/camada_psicografica.py` (1510, 1564, 1694, 2351, 2396) e `openai_client.py:419` (fallback). Implementação: `OpenAILLMClient.chat` (`:312`) |
| `structured[T](messages, response_model, *, temperature, retries=3) -> T` (async) | 101 | Structured output tipado. | LLM (HTTP) | Chamado por `questionario_service.py` (98–133), `sintese_service.py:127/266`, `geracao/gerador_personas.py:333/849` e `geracao/camada_psicografica.py` (várias). Implementação: `OpenAILLMClient.structured` (`:431`) |
| `is_reasoning() -> bool` | 110 | Indica se o modelo é de raciocínio, o que muda os parâmetros aceitos. | nenhum | Chamado por `entrevista_service.py:586/654`. Implementação: `OpenAILLMClient.is_reasoning` (`:177`) |

### `pkg/ports/messaging.py`
> Contratos de mensageria e tempo real: fila de orquestração (SQS), job store (Redis), Pub/Sub de grupos e tickets SSE. Todos são `Protocol` sem `runtime_checkable`.

#### Protocol `OrchestrationQueue`, implementado por `adapters/messaging/sqs_queue.py:SQSOrchestrationQueue`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `enviar(payload) -> None` (async) | 16 | Publica o pedido de geração. | SQS | Chamado por `OrquestracaoService.solicitar`. Implementação: `SQSOrchestrationQueue.enviar` (`sqs_queue.py:61`). Sem URL de fila, ou com fila inexistente, lança `FilaNaoConfigurada`; outra falha do boto lança `FalhaAoPublicar`. O `send_message` roda em `run_in_executor`. |

#### Protocol `JobStore`, implementado por `adapters/messaging/redis_job_store.py:RedisJobStore`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `buscar_status(job_id) -> Optional[dict]` (async) | 22 | Lê o meta e as personas do job. | Redis EXISTS/HGETALL | Chamado por `OrquestracaoService.status/persistir` e `OrquestracaoStreamService.stream`. Implementação: `RedisJobStore.buscar_status` (`:33`), que lê `persona_job:{id}:meta` e `persona_job:{id}:persona:{i}` |
| `personas_concluidas(job_id) -> list[dict]` (async) | 23 | Devolve o `dados_completos` (já parseado) das personas `concluido`. | Redis | Chamado por `OrquestracaoService.persistir`. Implementação: `RedisJobStore.personas_concluidas` (`:46`) |
| `marcar_persistido(job_id) -> None` (async) | 24 | Marca o meta como `persistido`. | Redis HSET | Chamado por `OrquestracaoService.persistir`. Implementação: `RedisJobStore.marcar_persistido` (`:59`) |

#### Protocol `EventBus`, implementado por `application/grupos_stream_service.py:GruposStreamService` (não por um adapter)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `publicar_mudanca(user_id) -> None` (async) | 30 | Avisa que a lista de grupos mudou. | Redis PUBLISH | Chamado por `GrupoService._publicar`. Implementação: `GruposStreamService.publicar_mudanca` (`:108`) |
| `stream_eventos(user_id, tenant_id, request) -> AsyncGenerator[str]` | 31 | Stream SSE de snapshots. | Redis SUBSCRIBE + DB | Chamado por `routes/personas_grupos_stream.py:27`. Implementação: `GruposStreamService.stream_eventos` (`:114`) |

#### Protocol `TicketStore`, implementado por `application/grupos_stream_service.py:GruposStreamService`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `emitir(user_id, tab_id=None, *, tenant_id=None) -> dict` | 39 | Emite o ticket JWT. | nenhum | Chamado por `routes/grupos.py:38`. Implementação: `GruposStreamService.emitir` (`:48`), em que `tenant_id` é obrigatório (`str`, sem default), diferente do port |
| `validar(ticket) -> tuple[str, Optional[str]]` (async) | 42 | Valida o ticket (uso único) e devolve `(sub, tenant)`. Ticket inválido lança `TicketInvalido`. | Redis SET NX | Chamado por `routes/personas_grupos_stream.py:25`. Implementação: `GruposStreamService.validar` (`:84`), que devolve `tuple[str, str]` |

`JobTicketService` (orquestração) e `GerarDiretoStreamService` também emitem e validam tickets, mas com assinaturas diferentes (`emitir(user_id, job_id)` e `validar(ticket, job_id)` síncronos), e não seguem este port.

### `pkg/ports/repositories.py`
> Contratos de persistência (Protocols, todos async). Recebem e devolvem entidades de domínio; as projeções de read-model devolvem `dict`. Todas as implementações ficam em `adapters/persistence/repositories.py`, exceto `UserDirectory` (`adapters/persistence/user_directory.py`). Quando a coluna "Chamado por" diz "nenhum em src", existem apenas testes ou nenhum uso.

#### Protocol `PersonaRepository` (`@runtime_checkable`), implementado por `SQLAlchemyPersonaRepository` (linha 62)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `listar(user_id) -> list[Persona]` | 27 | Personas do usuário. | DB | `persona_service.py:32`. Implementação na linha 66 |
| `obter(persona_id, user_id) -> Optional[Persona]` | 29 | Uma persona do usuário. | DB | `persona_service.py:36`. Implementação na linha 76 |
| `por_ids(ids, user_id=None) -> list[Persona]` | 31 | Busca por lista de ids. | DB | `persona_service.py:113`. Implementação na linha 86 |
| `por_grupo(grupo_id) -> list[Persona]` | 33 | Personas de um grupo. | DB | `grupo_service.py:55`. Implementação na linha 95 |
| `para_entrevista(user_id, persona_ids=None) -> list[Persona]` | 35 | Personas elegíveis para uma entrevista. | DB | `entrevista_service.py:573/628`. Implementação na linha 105 |
| `criar(persona) -> Persona` | 39 | Persiste uma persona nova (mesma regra de tenant de `inserir`). | DB | `persona_service.py:57`. Implementação na linha 132 |
| `inserir(persona) -> None` | 42 | Persiste com id já gerado. Sem `tenant_id`, resolve o tenant pelo dono em `public.users`; se não conseguir, lança `TenantNaoResolvido`. Nunca usa um tenant constante. | DB | `orquestracao_service.py:92`, `persona_generation.py:293`. Implementação na linha 139 |
| `deletar(persona_id, user_id) -> bool` | 52 | Exclui uma persona. | DB | `persona_service.py:74`. Implementação na linha 162 |
| `atualizar_grupo(persona_id, grupo, user_id=None) -> bool` | 54 | Muda o grupo da persona. | DB | `persona_service.py:83`. Implementação na linha 176 |
| `atualizar_calibracao(persona_id, dados, prompt_simulacao=None, user_id=None)` | 58 | Grava a calibração. | DB | `entrevista_service.py:106`. Implementação na linha 192 |
| `bulk_delete(ids, user_id=None) -> int` | 66 | Exclusão em massa. | DB | `persona_service.py:99`. Implementação na linha 210 |
| `bulk_grupo(ids, grupo, user_id=None) -> int` | 68 | Troca de grupo em massa. | DB | `persona_service.py:107`. Implementação na linha 233 |
| `ids_em_pesquisa_ativa(ids) -> list[str]` | 72 | Subconjunto dos ids que estão em entrevistas ativas. | DB | nenhum em src. Implementação na linha 247 |
| `bloqueios_em_pesquisa_ativa(ids) -> dict` | 75 | Mapa `persona_id → [entrevista_ids]`, usado no corpo do 409. | DB | `persona_service.py:67/92`. Implementação na linha 251 |

#### Protocol `GrupoRepository` (`@runtime_checkable`), implementado por `SQLAlchemyGrupoRepository` (linha 270)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `listar(tenant_id) -> list[dict]` | 81 | Projeção do grupo com `persona_ids`, `sample_count` e `generated_at`. | DB | `grupo_service.py:30`, `grupos_stream_service.py:123/144`. Implementação na linha 274 |
| `obter(grupo_id, user_id)` | 84 | Grupo pelo criador. | DB | nenhum em src. Implementação na linha 316 |
| `obter_do_tenant(grupo_id, tenant_id)` | 86 | Grupo pelo tenant. | DB | `grupo_service.py:41`. Implementação na linha 326 |
| `criar(grupo) -> GrupoPersona` | 89 | INSERT. | DB | `grupo_service.py:84`. Implementação na linha 336 |
| `atualizar(grupo_id, tenant_id, *, label, description, tags, attributes)` | 91 | UPDATE com escopo por tenant; devolve `None` se o grupo não existe. | DB | `grupo_service.py:111`. Implementação na linha 342 |
| `deletar(grupo_id, tenant_id) -> bool` | 104 | DELETE com escopo por tenant. | DB | `grupo_service.py:146`. Implementação na linha 374 |
| `entrevistas_ativas_do_grupo(grupo_id) -> list[str]` | 106 | Ids das entrevistas ativas (regra do 409). | DB | `grupo_service.py:137`. Implementação na linha 393 |

#### Protocol `PreviewRepository` (`@runtime_checkable`), implementado por `SQLAlchemyPreviewRepository` (linha 406)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `salvar(perfis, *, instrucoes, grupo, user_id, tenant_id)` | 112 | Substitui os previews do usuário. | DB | `preview_service.py:36`. Implementação na linha 410 |
| `listar(user_id)` | 123 | Lista os previews. | DB | `preview_service.py:48`, `persona_generation.py:448`. Implementação na linha 447 |
| `atualizar(preview_id, perfil, user_id) -> bool` | 125 | Atualiza um preview. | DB | `preview_service.py:62`. Implementação na linha 457 |
| `deletar(preview_id, user_id) -> bool` | 127 | Exclui um preview. | DB | `preview_service.py:69`. Implementação na linha 470 |
| `limpar(user_id) -> int` | 129 | Apaga todos os previews do usuário. | DB | `preview_service.py:76`, `persona_generation.py:477`. Implementação na linha 483 |

#### Protocol `EntrevistaRepository`, implementado por `SQLAlchemyEntrevistaRepository` (linha 504)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `listar(tenant_id)` | 135 | Entrevistas do tenant. | DB | `entrevista_service.py:1038`. Implementação na linha 510 |
| `obter(entrevista_id, user_id)` | 136 | Entrevista do usuário. | DB | `entrevista_service.py:974/1051`, `sintese_service.py:162`. Implementação na linha 521 |
| `obter_por_tenant(entrevista_id, tenant_id)` | 137 | Entrevista pelo tenant. | DB | `entrevista_service.py:999`. Implementação na linha 532 |
| `existe(entrevista_id) -> bool` | 138 | Verifica existência. | DB | `entrevista_service.py:725`. Implementação na linha 543 |
| `progresso(entrevista_id, user_id)` | 139 | Progresso da entrevista. | DB | `entrevista_service.py:730`. Implementação na linha 587 |
| `criar(entrevista)` | 140 | INSERT. | DB | `entrevista_service.py:548/622`. Implementação na linha 626 |
| `atualizar_status(entrevista_id, *, status, total_personas, processadas)` | 141 | UPDATE de status e contadores. | DB | `entrevista_service.py` (577, 582, 600, 643, 651, 692). Implementação na linha 630 |
| `incrementar_processadas(entrevista_id)` | 149 | Incrementa o contador de processadas. | DB | `entrevista_service.py:261`. Implementação na linha 649 |
| `atualizar(entrevista_id, tenant_id, *, nome, roteiro)` | 150 | Edita nome e roteiro. | DB | `entrevista_service.py:1022`. Implementação na linha 656 |
| `soft_delete(entrevista_id, tenant_id) -> bool` | 158 | Marca `deletado_em`. | DB | `entrevista_service.py:991`. Implementação na linha 681 |
| `deletar(entrevista_id, user_id) -> bool` | 159 | Exclusão física. | DB | nenhum em src. Implementação na linha 695 |
| `grupos_da_entrevista(entrevista_id)` | 160 | Grupos envolvidos na entrevista. | DB | `entrevista_service.py:1002/1027`. Implementação na linha 717 |
| `criar_status_persona(entrevista_id, persona_id, persona_nome)` | 162 | INSERT do status por persona. | DB | `entrevista_service.py:243`. Implementação na linha 730 |
| `atualizar_status_persona(entrevista_id, persona_id, status, erro=None)` | 165 | UPDATE do status por persona. | DB | `entrevista_service.py:220/262`. Implementação na linha 745 |
| `status_personas(entrevista_id)` | 168 | Lista os status por persona. | DB | nenhum em src. Implementação na linha 761 |
| `inserir_respostas(entrevista_id, persona_id, respostas)` | 170 | INSERT das respostas. | DB | `entrevista_service.py:260`. Implementação na linha 773 |
| `blocos(entrevista_id)` | 173 | Blocos distintos da entrevista. | DB | `sintese_service.py:58`. Implementação na linha 792 |
| `respostas_por_bloco(entrevista_id, bloco, limit=200)` | 174 | Respostas enriquecidas de um bloco. | DB | `sintese_service.py:59`. Implementação na linha 801 |
| `respostas_paginadas(...)` | 178 | Respostas com paginação. | DB | nenhum em src. Implementação na linha 829 |
| `count_respostas(...)` | 187 | Conta respostas. | DB | nenhum em src. Implementação na linha 870 |
| `count_perguntas_distintas(...)` | 188 | Conta perguntas distintas. | DB | nenhum em src. Implementação na linha 889 |
| `respostas_por_persona(entrevista_id, user_id=None)` | 191 | Respostas agrupadas e ordenadas por persona. | DB | `entrevista_service.py:785`, `sintese_service.py:209`. Implementação na linha 909 |
| `resultado_agregado(entrevista_id)` | 195 | Resultado agregado em um round-trip (`f_resultado_entrevista`). | DB (função SQL) | `entrevista_service.py:936`. Implementação na linha 569 |
| `dados_para_pdf(entrevista_id, user_id=None)` | 197 | Dados da exportação em PDF. | DB | `entrevista_service.py:1053`. Implementação na linha 968 |

A implementação tem também `obter_por_id` (linha 557), usado em `entrevista_service.py:781`, que não está declarado no port.

#### Protocol `SettingRepository`, implementado por `SQLAlchemySettingRepository` (linha 1187)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `get(key, default=None)` | 203 | Lê uma chave da tabela `settings`. | DB | `settings_service.py:33–35`. Implementação na linha 1191 |
| `set(key, value)` | 204 | Grava uma chave. | DB | `settings_service.py:57–59`. Implementação na linha 1195 |

#### Protocol `SinteseRepository`, implementado por `SQLAlchemySinteseRepository` (linha 1019)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `get_sinteses(entrevista_id, user_id=None)` | 210 | Sínteses por bloco. | DB | `sintese_service.py:204`. Implementação na linha 1023 |
| `salvar_sintese(entrevista_id, bloco, sintese, citacoes=None)` | 213 | Grava a síntese de um bloco. | DB | `sintese_service.py:176`. Implementação na linha 1073 |
| `get_citacoes(entrevista_id, user_id=None) -> dict` | 216 | Mapa `{bloco: [{texto, persona_id}]}`. | DB | nenhum em src (o serviço usa `get_sinteses_e_citacoes`, linha 1043 da implementação, que não está no port). Implementação na linha 1094 |
| `salvar_sintese_pergunta(...)` | 218 | Grava a síntese de uma pergunta. | DB | `sintese_service.py:187`. Implementação na linha 1117 |
| `get_sinteses_perguntas(entrevista_id, user_id=None)` | 221 | Sínteses por pergunta. | DB | `entrevista_service.py:793`, `sintese_service.py:207`. Implementação na linha 1138 |
| `salvar_sintese_geral(entrevista_id, payload)` | 224 | Grava a síntese geral. | DB | `sintese_service.py:276`. Implementação na linha 1160 |
| `get_sintese_geral(entrevista_id, user_id=None)` | 225 | Lê a síntese geral. | DB | `entrevista_service.py:797`. Implementação na linha 1175, que não aceita `user_id` |

#### Protocol `UserDirectory` (`@runtime_checkable`), implementado por `adapters/persistence/user_directory.py:SQLAlchemyUserDirectory` (linha 30)

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `mjv_atribuido(user_id, customer_id) -> bool` | 238 | Diz se o membro MJV está atribuído ao customer. | DB (`public.mjv_customer_assignments`) | `adapters/http/auth.py:117`. Implementação na linha 36 |
| `customer_default_mjv(user_id) -> Optional[str]` | 240 | Customer padrão do usuário MJV. | DB | `adapters/http/auth.py:123`. Implementação na linha 64 |

### `pkg/ports/unit_of_work.py`
> Fronteira transacional: cada caso de uso corresponde a uma transação. Agrega os repositórios.

#### Protocol `UnitOfWork` (`@runtime_checkable`), implementado por `adapters/persistence/unit_of_work.py:SQLAlchemyUnitOfWork`

Atributos: `personas`, `grupos`, `previews`, `entrevistas`, `sinteses`, `settings`, `users`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por / implementação |
|---|---|---|---|---|
| `__aenter__() -> Self` | 32 | Abre a sessão e instancia os repositórios. | DB (sessão) | Todo `async with uow` dos services. Implementação na linha 30, que cria uma `AsyncSession` e os 6 repositórios SQLAlchemy. `users` é criado no `__init__` e usa sessões próprias, fora da transação. |
| `__aexit__(*args) -> None` | 34 | Encerra a sessão. | DB | Implementação na linha 40: rollback se houve exceção, e `close` sempre. Não há commit implícito. |
| `commit() -> None` | 36 | Confirma a transação. | DB COMMIT | `grupo_service`, `orquestracao_service` e demais services. Implementação na linha 45 |

---

### Diagramas

#### Orquestração assíncrona: SQS, job store Redis e SSE

```mermaid
sequenceDiagram
    participant Front as Front
    participant Rota as RotaOrquestracao
    participant Svc as OrquestracaoService
    participant Fila as SQSOrchestrationQueue
    participant Tk as JobTicketService
    participant Lambda as LambdasGeracao
    participant Redis as RedisJobStore
    participant Stream as OrquestracaoStreamService
    participant Interno as RotaInterno
    participant DB as Postgres

    Front->>Rota: POST /personas/orquestracao
    Rota->>Rota: valida quantidade 1..20 (400)
    Rota->>Svc: solicitar(...)
    Svc->>Fila: enviar(payload com job_id)
    alt sem URL ou fila inexistente
        Fila-->>Front: FilaNaoConfigurada 503
    else falha do boto
        Fila-->>Front: FalhaAoPublicar 502
    else ok
        Fila-->>Svc: ok
        Svc-->>Rota: job_id
        Rota->>Tk: emitir(user_id, job_id)
        Rota-->>Front: 202 job_id + ticket
    end
    Lambda->>Fila: consome mensagem
    Lambda->>Redis: HSET meta, persona i, sub_etapa, pendentes
    Front->>Rota: GET /orquestracao/job_id/stream?ticket
    Rota->>Tk: validar(ticket, job_id)
    Rota->>Svc: status(job_id)
    Svc->>Redis: buscar_status
    alt status None
        Rota-->>Front: 404
    else existe
        loop a cada poll_seconds
            Stream->>Redis: buscar_status(job_id)
            alt status None ou meta erro
                Stream-->>Front: data tipo erro
            else assinatura mudou
                Stream-->>Front: data progresso
            end
            opt terminou
                Stream-->>Front: data concluido com falhas
            end
        end
    end
    Lambda->>Interno: POST /personas/interno/orquestracao/job_id/concluido
    Interno->>Svc: persistir(job_id)
    Svc->>Redis: buscar_status
    alt ja persistido
        Svc-->>Interno: 0
    else
        Svc->>Redis: personas_concluidas
        Svc->>DB: personas.inserir por persona e commit
        Svc->>Redis: marcar_persistido (HSET status)
    end
    Interno-->>Lambda: 204 ou 502 em qualquer excecao
```

#### Ports e implementações concretas

```mermaid
classDiagram
    class UnitOfWork {
        <<Protocol>>
        +personas
        +grupos
        +previews
        +entrevistas
        +sinteses
        +settings
        +users
        +commit()
    }
    class PersonaRepository {
        <<Protocol>>
    }
    class GrupoRepository {
        <<Protocol>>
    }
    class PreviewRepository {
        <<Protocol>>
    }
    class EntrevistaRepository {
        <<Protocol>>
    }
    class SinteseRepository {
        <<Protocol>>
    }
    class SettingRepository {
        <<Protocol>>
    }
    class UserDirectory {
        <<Protocol>>
    }
    class LLMClient {
        <<Protocol>>
        +chat()
        +structured()
        +is_reasoning()
    }
    class LLMUsageSink {
        <<Protocol>>
        +publish()
        +registrar_descarte()
    }
    class OrchestrationQueue {
        <<Protocol>>
        +enviar()
    }
    class JobStore {
        <<Protocol>>
        +buscar_status()
        +personas_concluidas()
        +marcar_persistido()
    }
    class EventBus {
        <<Protocol>>
        +publicar_mudanca()
        +stream_eventos()
    }
    class TicketStore {
        <<Protocol>>
        +emitir()
        +validar()
    }
    UnitOfWork <|.. SQLAlchemyUnitOfWork
    PersonaRepository <|.. SQLAlchemyPersonaRepository
    GrupoRepository <|.. SQLAlchemyGrupoRepository
    PreviewRepository <|.. SQLAlchemyPreviewRepository
    EntrevistaRepository <|.. SQLAlchemyEntrevistaRepository
    SinteseRepository <|.. SQLAlchemySinteseRepository
    SettingRepository <|.. SQLAlchemySettingRepository
    UserDirectory <|.. SQLAlchemyUserDirectory
    LLMClient <|.. OpenAILLMClient
    LLMUsageSink <|.. ApiAppUsageClient
    OrchestrationQueue <|.. SQSOrchestrationQueue
    JobStore <|.. RedisJobStore
    EventBus <|.. GruposStreamService
    TicketStore <|.. GruposStreamService
    SQLAlchemyUnitOfWork --> SQLAlchemyPersonaRepository
    SQLAlchemyUnitOfWork --> SQLAlchemyGrupoRepository
    SQLAlchemyUnitOfWork --> SQLAlchemyUserDirectory
    OpenAILLMClient --> LLMUsageSink : usage_sink
```

Arquivos: `SQLAlchemy*Repository` estão em `adapters/persistence/repositories.py`, `SQLAlchemyUnitOfWork` em `adapters/persistence/unit_of_work.py` e `SQLAlchemyUserDirectory` em `adapters/persistence/user_directory.py`. `OpenAILLMClient` fica em `adapters/llm/openai_client.py`, `ApiAppUsageClient` em `adapters/usage/api_app_usage_client.py`, `SQSOrchestrationQueue` em `adapters/messaging/sqs_queue.py` e `RedisJobStore` em `adapters/messaging/redis_job_store.py`. `GruposStreamService` está em `application/grupos_stream_service.py`.

#### Erros de domínio para HTTP (`adapters/http/error_handlers.py`)

```mermaid
flowchart TD
    E["DomainError levantado na rota ou service"] --> H["domain_error_handler: _ERROR_STATUS.get(type(exc), 400)"]
    H --> P{"isinstance PersonaEmEntrevistaAtiva?"}
    P -- "sim" --> C409["409 com detail dict: message, personas_bloqueadas, entrevistas_ativas"]
    P -- "nao" --> M{"tipo exato"}
    M --> N404["404: PersonaNaoEncontrada, GrupoNaoEncontrado, EntrevistaNaoEncontrada, PreviewNaoEncontrado"]
    M --> N400["400: QuantidadeInvalida, PayloadVazio, ou tipo nao mapeado"]
    M --> N422["422: RoteiroVazio, ProviderNaoConfigurado, RegraDominio"]
    M --> N401["401: TicketInvalido"]
    M --> N403["403: TicketDeOutroJob"]
    M --> N503["503: DependenciaIndisponivel, FilaNaoConfigurada"]
    M --> N502["502: FalhaAoPublicar"]
    M --> N500["500: TenantNaoResolvido"]
    N404 --> B["corpo: detail = NomeDaClasse: mensagem"]
    N400 --> B
    N422 --> B
    N401 --> B
    N403 --> B
    N503 --> B
    N502 --> B
    N500 --> B
```

A busca no handler é por `type(exc)` exato, então uma subclasse futura de um erro mapeado cairia no 400 padrão. A rota interna `concluir_orquestracao` captura qualquer `Exception`, inclusive `TenantNaoResolvido`, e responde 502 sem passar pelo handler.

---

<a id="parte-5"></a>

## Parte 5 — Adapters de persistência (PostgreSQL / SQLAlchemy)

Pasta: `pkg/adapters/persistence/` (commit e73c36ef). É a única camada que conhece SQLAlchemy. Usa SQLAlchemy 2.x async com o driver asyncpg (ou aiosqlite nos testes). As tabelas próprias ficam no schema `personas`. As leituras cruzadas vão a `public.users` e `public.mjv_customer_assignments`. Nos modelos ORM não há FK: as FKs reais (inclusive as cross-schema) são criadas só pelo Alembic.

**Notas gerais sobre o isolamento:**
- **Leituras por tenant:** `grupos.listar`, `grupos.obter_do_tenant`, `grupos.atualizar`, `grupos.deletar`, `entrevistas.listar`, `entrevistas.obter_por_tenant`, `entrevistas.atualizar` e `entrevistas.soft_delete`.
- **Escopo por `user_id`:** as leituras de personas e previews, além de vários métodos de entrevista e síntese.
- **Sem nenhum escopo:** `existe`, `obter_por_id`, `resultado_agregado`, `atualizar_status`, `incrementar_processadas`, os métodos de status por persona, `blocos`, `respostas_por_bloco`, `salvar_*`, `get_sintese_geral` e `por_grupo`. Nesses casos, quem autoriza é o chamador.
- **Escritas de persona e preview:** o `tenant_id` é obrigatório. Ele vem do request ou é resolvido pelo dono em `public.users` (`tenant_resolution.tenant_do_dono`). Quando nenhum dos dois resolve, a escrita lança `TenantNaoResolvido`.

---

### `pkg/adapters/persistence/__init__.py`
> O arquivo tem só a docstring ("Adapter de persistência: SQLAlchemy async (único lugar que conhece o banco)"). Não tem código nem reexporta nada.

---

### `pkg/adapters/persistence/database.py`
> Cria a engine assíncrona global e a fábrica de sessões. Mantém o tuning de pool do serviço original, pensado para o RDS acessado via VPN. Os parâmetros libpq do psycopg2 são traduzidos para os do asyncpg (`timeout`, `server_settings.statement_timeout`). Depende de `config.get_settings` (`async_database_url`) e de `sqlalchemy.ext.asyncio`.

Constantes do módulo: `_POOL_SIZE=5`, `_MAX_OVERFLOW=10`, `_POOL_RECYCLE=1800`.

#### Funções do módulo
| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_connect_args(url) -> dict` | 44 | Se a URL contém `asyncpg`, devolve `{"timeout": 10, "server_settings": {"statement_timeout": "30000"}}`. Caso contrário, devolve `{}`. | nenhum | `database.py:build_engine` |
| `build_engine(url=None) -> AsyncEngine` | 53 | Cria a engine async. Com `url=None`, usa `settings.async_database_url`. Para SQLite, cria sem parâmetros de pool. Para os demais, liga `pool_pre_ping=True`, `pool_size=5`, `max_overflow=10` e `pool_recycle=1800`. | Cria o pool de conexões (lazy: não conecta na hora) | `database.py:get_engine` (nenhum chamador externo em `src`) |
| `get_engine() -> AsyncEngine` | 72 | Singleton via `lru_cache(maxsize=1)`: a engine é criada uma vez por processo. | Cria a engine na primeira chamada | `database.py:get_sessionmaker`, `main.py` (lifespan: `dispose()` no shutdown, se estiver em cache) |
| `get_sessionmaker() -> async_sessionmaker` | 77 | Singleton (`lru_cache`) de `async_sessionmaker(engine, expire_on_commit=False)`. | nenhum | `dependencies.py:get_uow`, `adapters/http/auth.py` (cria o `SQLAlchemyUserDirectory`), `database.py:get_session` |
| `get_session()` (asynccontextmanager) | 82 | Sessão transacional avulsa. Faz `yield`, depois `commit`. Se der exceção, faz `rollback`, registra o log e relança. Sempre fecha a sessão no fim. | DB: COMMIT/ROLLBACK de uma sessão | `adapters/http/routes/health.py` (health-check `SELECT 1`) |

---

### `pkg/adapters/persistence/models.py`
> Modelos ORM declarativos (`ORMBase`) que espelham o schema `personas` do serviço original, com os mesmos nomes de tabela e coluna. A DDL é governada pelo Alembic: `alembic/env.py` usa `ORMBase.metadata`. Todas as relações são `viewonly=True`, com `primaryjoin` usando `foreign(...)`, porque não há `ForeignKey` declarada no ORM. Datas são guardadas como `String(50)` em ISO-8601. Colunas "JSON" são `Text` com JSON serializado.

**Constantes e tipos do módulo:**
- `MediumText = sa.Text()`.
- `UserId = Uuid(as_uuid=False)`: é `uuid` no banco e `str` no Python. Referencia `public.users.id`.
- `DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"`: é o `server_default` de `tenant_id` em três tabelas e o fallback em `grupo_to_orm`.

#### Classe `ORMBase`
Subclasse de `DeclarativeBase`, sem métodos. Concentra a metadata de todas as tabelas.

#### Tabelas (todas no schema `personas`)
| Classe | Tabela | PK | Colunas principais | Índices | Relacionamentos (viewonly) |
|---|---|---|---|---|---|
| `GrupoPersona` | `grupos_persona` | `id` String(36) | `label` Text NOT NULL, `description`, `tipo` String(10) NOT NULL, `tags` ARRAY(Text), `attributes` (JSON-texto), `participantes` int, `briefing` (JSON-texto), `user_id` uuid NOT NULL, `tenant_id` String(36) NOT NULL (default DEV), `criado_em` NOT NULL, `atualizado_em` | `user_id`, `tenant_id` | `personas` → `Persona` (1-N por `Persona.grupo_id`) |
| `Setting` | `settings` | `key` String(255) | `value` Text | — | — |
| `Persona` | `personas` | `id` String(36) | `nome`, `criado_em`, `dados` (JSON-texto), `grupo` (texto livre), `grupo_id` String(36), `prompt_simulacao`, `user_id` uuid, `tenant_id` NOT NULL (default DEV) | `grupo_id`, `user_id`, `tenant_id` | `grupo_rel` → GrupoPersona (N-1), `respostas` → RespostaEntrevista, `status` → EntrevistaPersonaStatus |
| `Entrevista` | `entrevistas` | `id` String(36) | `nome`, `arquivo_path`, `status` String(50), `criado_em`, `total_personas` int (default 0), `processadas` int (default 0), `roteiro` (JSON-texto), `objetivo`, `user_id` uuid, `tenant_id` String(36) **nullable**, `deletado_em` (soft delete) | `user_id`, `tenant_id`, `deletado_em` | `respostas`, `sinteses`, `sinteses_perguntas`, `sinteses_gerais`, `status_personas` (todas 1-N) |
| `RespostaEntrevista` | `respostas_entrevista` | `id` | `entrevista_id`, `persona_id`, `bloco`, `pergunta`, `resposta`, `criado_em` | `entrevista_id`, `persona_id` | `entrevista`, `persona` (N-1) |
| `SinteseEntrevista` | `sinteses_entrevista` | `id` | `entrevista_id`, `bloco`, `sintese`, `citacoes` (JSON-texto, lista), `criado_em` | `entrevista_id` | `entrevista` |
| `SintesePergunta` | `sinteses_perguntas` | `id` | `entrevista_id`, `bloco`, `pergunta`, `sintese`, `criado_em` | `entrevista_id` | `entrevista` |
| `SinteseGeralEntrevista` | `sinteses_gerais_entrevista` | `id` | `entrevista_id`, `payload` (JSON-texto), `criado_em` | `entrevista_id` | `entrevista` |
| `PreviewPersona` | `preview_personas` | `id` | `perfil` (JSON-texto), `criado_em`, `instrucoes`, `grupo`, `user_id` uuid, `tenant_id` NOT NULL (default DEV) | `user_id`, `tenant_id` | — |
| `EntrevistaPersonaStatus` | `entrevista_persona_status` | `id` | `entrevista_id`, `persona_id` (sem índice no ORM), `persona_nome`, `status`, `iniciado_em`, `concluido_em`, `erro` | `entrevista_id` | `entrevista`, `persona` |

Só quatro tabelas têm `tenant_id`: `grupos_persona`, `personas`, `entrevistas` e `preview_personas`. As tabelas-filhas (respostas, sínteses, status) herdam o escopo pela entrevista.

---

### `pkg/adapters/persistence/mappers.py`
> Converte objetos ORM em objetos de domínio e vice-versa, para que nenhum objeto SQLAlchemy vaze para dentro do domínio. A leitura do JSON das colunas Text usa `safe_json_load`, que tolera dados corrompidos. Nas colunas de texto puro, a escrita aplica `sem_nul`, que remove o byte NUL (motivo: incidente de 19/08/2026 em `prompt_simulacao`). Depende de `models`, `domain` e `domain.persona_dados`.

#### Funções do módulo
| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_dumps(obj) -> str \| None` | 36 | Faz `json.dumps(obj, ensure_ascii=False)`. Com `None`, devolve `None`. Não precisa de `sem_nul` porque o `json.dumps` já escapa o NUL. | nenhum | `mappers.py` (persona/grupo/entrevista to_orm), `repositories.py` (calibração, grupo.atualizar, preview, entrevista.atualizar, sínteses) |
| `persona_to_domain(row) -> Persona` | 51 | Converte ORM em domínio. `dados` passa por `safe_json_load(...) or {}`. | nenhum | `repositories.py:SQLAlchemyPersonaRepository` (listar, obter, por_ids, por_grupo, para_entrevista, criar) |
| `persona_to_orm(p) -> PersonaORM` | 65 | Converte domínio em ORM. Se `prompt_simulacao` for `None`, usa `dados["prompt_simulacao"]`. Aplica `sem_nul` em nome, grupo e prompt. **Não** usa fallback de tenant: o `tenant_id` fica como veio, e o repositório decide o valor. | nenhum | `repositories.py:SQLAlchemyPersonaRepository.criar/inserir` |
| `grupo_to_domain(row) -> GrupoPersona` | 88 | Converte ORM em domínio. `attributes` e `briefing` passam por `safe_json_load`. | nenhum | `repositories.py:SQLAlchemyGrupoRepository` (listar, obter, obter_do_tenant, criar, atualizar) |
| `grupo_to_orm(g) -> GrupoORM` | 105 | Converte domínio em ORM. Aplica `sem_nul` em label e description e serializa attributes e briefing. **Mantém `tenant_id = g.tenant_id or DEV_TENANT_ID`**, ao contrário de persona e preview. | nenhum | `repositories.py:SQLAlchemyGrupoRepository.criar` |
| `entrevista_to_domain(row) -> Entrevista` | 124 | Converte ORM em domínio. Contadores com `or 0`; `roteiro` passa por `safe_json_load`. | nenhum | `repositories.py:SQLAlchemyEntrevistaRepository` (listar, obter*, atualizar) |
| `entrevista_to_orm(e) -> EntrevistaORM` | 141 | Converte domínio em ORM. Aplica `sem_nul` em nome, arquivo_path e objetivo e serializa `roteiro`. Passa `tenant_id` sem fallback, e ele pode ser `None`, porque a coluna é nullable. | nenhum | `repositories.py:SQLAlchemyEntrevistaRepository.criar` |
| `resposta_to_domain(row) -> RespostaEntrevista` | 160 | Cópia campo a campo. | nenhum | **Nenhum chamador** em `src` (código morto) |
| `status_persona_to_domain(row) -> EntrevistaPersonaStatus` | 172 | Cópia campo a campo. | nenhum | `repositories.py:SQLAlchemyEntrevistaRepository.status_personas` |
| `sintese_to_domain(row) -> SinteseEntrevista` | 185 | `citacoes` passa por `safe_json_load`. Se o resultado não for uma lista, vira `None`. | nenhum | `repositories.py:SQLAlchemySinteseRepository.get_sinteses` |
| `sintese_pergunta_to_domain(row) -> SintesePergunta` | 197 | Cópia campo a campo. | nenhum | `repositories.py:SQLAlchemySinteseRepository.get_sinteses_perguntas` |
| `preview_to_domain(row) -> PreviewPersona` | 210 | `perfil` passa por `safe_json_load(...) or {}`. | nenhum | `repositories.py:SQLAlchemyPreviewRepository.listar` |

---

### `pkg/adapters/persistence/repositories.py`
> Implementações concretas dos ports de repositório (`ports/repositories.py`), todas sobre uma `AsyncSession` compartilhada que a Unit of Work recebe. Nenhum método faz commit: as escritas fazem `add`/`flush` ou `execute(update/delete)`, e o commit é do `uow.commit()`. Na coluna "Chamado por", `svc` = `pkg/application/<arquivo>.py`. O acesso é sempre `uow.<repo>.<método>`.

#### Classe `SQLAlchemyPersonaRepository`
Repositório de `personas.personas`, acessado como `uow.personas`. As leituras filtram por `user_id`, não por tenant.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 63 | Guarda a sessão em `self._s`. | nenhum | `unit_of_work.py:__aenter__` |
| `listar(user_id) -> list[Persona]` | 66 | Lista as personas do usuário em ordem de `criado_em DESC`. | SELECT `personas` WHERE user_id; sem filtro de tenant | `persona_service.py` |
| `obter(persona_id, user_id) -> Persona\|None` | 76 | Busca uma persona pelo id e pelo dono. | SELECT `personas` WHERE id AND user_id; sem tenant | `persona_service.py` |
| `por_ids(ids, user_id=None) -> list[Persona]` | 86 | Busca por uma lista de ids. Com lista vazia, devolve `[]`. Filtra por `user_id` só quando ele é informado. | SELECT `personas` WHERE id IN (+user_id opcional); sem tenant | `persona_service.py` |
| `por_grupo(grupo_id) -> list[Persona]` | 95 | Lista as personas de um grupo em ordem de `criado_em DESC`. | SELECT `personas` WHERE grupo_id; **sem escopo de user/tenant** | `grupo_service.py` |
| `para_entrevista(user_id, persona_ids=None) -> list[Persona]` | 105 | Devolve as personas do usuário, opcionalmente restritas a `persona_ids`. | SELECT `personas` WHERE user_id (+id IN); sem tenant | `entrevista_service.py` |
| `_tenant_efetivo(persona) -> str` | 114 | Usa o `persona.tenant_id` (com `strip`) se ele existir. Caso contrário, chama `tenant_do_dono(session, user_id)`. Se nenhum resolver, lança `TenantNaoResolvido`. | SELECT `public.users` (em SAVEPOINT) quando falta o tenant | `criar`, `inserir` |
| `criar(persona) -> Persona` | 132 | Converte com `persona_to_orm`, define o tenant efetivo, faz `add` + `flush` e devolve o domínio. | INSERT `personas` (tenant obrigatório); pode lançar TenantNaoResolvido | `persona_service.py` |
| `inserir(persona) -> None` | 139 | Igual a `criar`, mas não devolve nada. | INSERT `personas` | `orquestracao_service.py`, `persona_generation.py` |
| `_apagar_filhos_persona(persona_ids)` | 145 | Apaga as respostas e os status ligados às personas (FK `ON DELETE RESTRICT`) antes de excluí-las. | DELETE `respostas_entrevista`, `entrevista_persona_status` WHERE persona_id IN | `deletar`, `bulk_delete` |
| `deletar(persona_id, user_id) -> bool` | 162 | Busca pelo id e pelo dono. Se não achar, devolve False. Se achar, apaga os filhos e depois a persona (`session.delete`). | SELECT + DELETE `respostas_entrevista`, `entrevista_persona_status`, `personas`; escopo user_id | `persona_service.py` |
| `atualizar_grupo(persona_id, grupo, user_id=None) -> bool` | 176 | Normaliza `grupo` (string vazia vira `None`) e grava a coluna texto `grupo`. Devolve False se a persona não existir. | SELECT + UPDATE (dirty) `personas`; escopo user_id | `persona_service.py` |
| `atualizar_calibracao(persona_id, dados, prompt_simulacao=None, user_id=None)` | 192 | Se a persona existe, regrava `dados` (JSON) e `prompt_simulacao`. Aqui o prompt **não** passa por `sem_nul`. | SELECT + UPDATE `personas`; escopo user_id | `entrevista_service.py` |
| `bulk_delete(ids, user_id=None) -> int` | 210 | Seleciona só os ids que pertencem ao usuário, apaga os filhos e depois as personas. Devolve o `rowcount`. | SELECT + DELETE (filhos + `personas`); escopo user_id | `persona_service.py` |
| `bulk_grupo(ids, grupo, user_id=None) -> int` | 233 | Faz um UPDATE em massa da coluna `grupo` (normalizada). Devolve o `rowcount`. | UPDATE `personas` WHERE id IN AND user_id | `persona_service.py` |
| `ids_em_pesquisa_ativa(ids) -> list[str]` | 247 | Devolve as chaves de `bloqueios_em_pesquisa_ativa`. | SELECT (via método abaixo) | **Nenhum chamador** em `src` (só está declarado no port) |
| `bloqueios_em_pesquisa_ativa(ids) -> dict[str, list[str]]` | 251 | Monta o mapa persona_id → ids das entrevistas com `status='processando'`. | SELECT `entrevista_persona_status` JOIN `entrevistas`; sem tenant | `persona_service.py` |

#### Classe `SQLAlchemyGrupoRepository`
Repositório de `personas.grupos_persona`, acessado como `uow.grupos`. O grupo é compartilhado no tenant: leitura, edição e exclusão filtram por `tenant_id`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 271 | Guarda a sessão. | nenhum | `unit_of_work.py` |
| `listar(tenant_id) -> list[dict]` | 274 | Faz um único SELECT: grupo + `array_agg(persona.id)` + `count` + `max(persona.criado_em)`, com OUTER JOIN em personas, `GROUP BY` do grupo e ordem `criado_em DESC`. Monta dicts com `persona_ids`, `sample_count`, `generated_at` e `created_at`. O JOIN exige `persona.user_id = grupo.user_id`. | SELECT `grupos_persona` LEFT JOIN `personas`; **filtra por tenant** | `grupo_service.py`, `grupos_stream_service.py` |
| `obter(grupo_id, user_id) -> GrupoPersona\|None` | 316 | Busca pelo id e pelo dono. | SELECT `grupos_persona` WHERE id AND user_id | **Nenhum chamador** em `src` |
| `obter_do_tenant(grupo_id, tenant_id)` | 326 | Busca pelo id e pelo tenant. | SELECT `grupos_persona`; **filtra por tenant** | `grupo_service.py` |
| `criar(grupo) -> GrupoPersona` | 336 | Converte com `grupo_to_orm` (tenant com fallback DEV), faz `add` + `flush`. | INSERT `grupos_persona` | `grupo_service.py` |
| `atualizar(grupo_id, tenant_id, *, label, description, tags, attributes)` | 342 | Atualiza só os campos que não são `None`, define `atualizado_em=now` e faz `flush`. Devolve o domínio, ou `None` se o grupo não existir. | SELECT + UPDATE `grupos_persona`; **filtra por tenant** | `grupo_service.py` |
| `deletar(grupo_id, tenant_id) -> bool` | 374 | Busca por tenant. Se achar, desassocia as personas (`grupo_id=NULL`) e apaga o grupo. | SELECT + UPDATE `personas` (sem filtro de tenant no UPDATE) + DELETE `grupos_persona`; tenant no SELECT | `grupo_service.py` |
| `entrevistas_ativas_do_grupo(grupo_id) -> list[str]` | 393 | Lista os ids distintos das entrevistas `processando` que têm status ligado a personas do grupo (subquery). | SELECT `entrevistas` JOIN `entrevista_persona_status` + subquery `personas`; sem tenant | `grupo_service.py` |

#### Classe `SQLAlchemyPreviewRepository`
Repositório de `personas.preview_personas`, acessado como `uow.previews`. É um rascunho de perfis por usuário.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 407 | Guarda a sessão. | nenhum | `unit_of_work.py` |
| `salvar(perfis, *, instrucoes, grupo, user_id, tenant_id)` | 410 | Resolve o tenant uma única vez: usa o informado ou chama `tenant_do_dono`. Se não resolver, lança `TenantNaoResolvido`. Em seguida, apaga todos os previews do usuário e insere um registro por perfil (uuid4, `now`). Termina com `flush`. Tem um `import uuid` local redundante. | SELECT `public.users` (opcional) + DELETE + INSERT `preview_personas`; tenant obrigatório na escrita | `preview_service.py` |
| `listar(user_id) -> list[PreviewPersona]` | 447 | Lista os previews do usuário em ordem de `criado_em ASC`. | SELECT `preview_personas` WHERE user_id; sem tenant | `persona_generation.py`, `preview_service.py` |
| `atualizar(preview_id, perfil, user_id) -> bool` | 457 | Regrava `perfil` em JSON. Devolve False se o preview não existir. | SELECT + UPDATE `preview_personas`; escopo user_id | `preview_service.py` |
| `deletar(preview_id, user_id) -> bool` | 470 | Apaga um preview do usuário. | SELECT + DELETE `preview_personas`; escopo user_id | `preview_service.py` |
| `limpar(user_id) -> int` | 483 | Apaga todos os previews do usuário e devolve o `rowcount`. | DELETE `preview_personas` WHERE user_id | `persona_generation.py`, `preview_service.py` |

#### Funções do módulo
| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_resposta_enriquecida(r) -> dict` | 490 | Monta um dict com todas as colunas de `RespostaEntrevista` mais `persona_nome` e `persona_dados`, tirados de uma linha com JOIN. | nenhum | `SQLAlchemyEntrevistaRepository.dados_para_pdf` (`respostas_paginadas` duplica essa lógica inline) |

#### Classe `SQLAlchemyEntrevistaRepository`
Repositório de `personas.entrevistas` e das tabelas-filhas (respostas e status por persona), acessado como `uow.entrevistas`. As leituras ignoram as linhas com `deletado_em` preenchido, exceto `existe`, `soft_delete`, `deletar`, `dados_para_pdf` e as verificações de posse com `user_id`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 505 | Guarda a sessão. | nenhum | `unit_of_work.py` |
| `listar(tenant_id) -> list[Entrevista]` | 510 | Lista as entrevistas não excluídas do tenant em ordem de `criado_em DESC`. | SELECT `entrevistas`; **filtra por tenant** + `deletado_em IS NULL` | `entrevista_service.py` |
| `obter(entrevista_id, user_id)` | 521 | Busca pelo id e pelo dono, ignorando as excluídas. | SELECT `entrevistas` WHERE id AND user_id | `entrevista_service.py`, `sintese_service.py` |
| `obter_por_tenant(entrevista_id, tenant_id)` | 532 | Busca pelo id e pelo tenant, ignorando as excluídas. | SELECT `entrevistas`; **filtra por tenant** | `entrevista_service.py` |
| `existe(entrevista_id) -> bool` | 543 | Diz se a PK está ocupada. De propósito, não aplica escopo nem filtra `deletado_em`: é chamado antes de um INSERT que adota o `pesquisa_id`. | SELECT `entrevistas.id`; sem escopo | `entrevista_service.py` |
| `obter_por_id(entrevista_id)` | 557 | Busca só pelo id, ignorando as excluídas. A autorização fica com o chamador. | SELECT `entrevistas`; sem escopo | `entrevista_service.py` |
| `resultado_agregado(entrevista_id) -> dict\|None` | 569 | Executa `SELECT personas.f_resultado_entrevista(:id)`, faz o parse do JSON (se vier como string) e devolve `None` quando `entrevista` é nulo. | SELECT (função SQL em `entrevistas`, `respostas_entrevista`, `personas`, `sinteses_*`); sem escopo | `entrevista_service.py` |
| `progresso(entrevista_id, user_id) -> dict\|None` | 587 | Lê a entrevista do usuário, calcula o percentual (1 casa decimal) e lista os status por persona ordenados por `iniciado_em`. | SELECT `entrevistas` (user_id) + SELECT `entrevista_persona_status` | `entrevista_service.py` |
| `criar(entrevista) -> None` | 626 | Faz `add(entrevista_to_orm)` + `flush`. Não resolve tenant aqui: o `tenant_id` vem do domínio e pode ser `None`. | INSERT `entrevistas` | `entrevista_service.py` |
| `atualizar_status(entrevista_id, *, status, total_personas, processadas)` | 630 | Faz `session.get` pela PK e atualiza os campos que não são `None`. Se a entrevista não existir, não faz nada. | SELECT por PK + UPDATE `entrevistas`; sem escopo | `entrevista_service.py` |
| `incrementar_processadas(entrevista_id)` | 649 | Incremento atômico no SQL: `processadas = processadas + 1`. | UPDATE `entrevistas`; sem escopo | `entrevista_service.py` |
| `atualizar(entrevista_id, tenant_id, *, nome, roteiro)` | 656 | Edita o nome e/ou o roteiro (JSON) de uma entrevista não excluída do tenant e faz `flush`. Devolve o domínio ou `None`. | SELECT + UPDATE `entrevistas`; **filtra por tenant** | `entrevista_service.py` |
| `soft_delete(entrevista_id, tenant_id) -> bool` | 681 | Define `deletado_em=now` se ainda for `None`, o que torna a operação idempotente. Devolve True se a entrevista existir no tenant. | SELECT + UPDATE `entrevistas`; **filtra por tenant** | `entrevista_service.py` |
| `deletar(entrevista_id, user_id) -> bool` | 695 | Hard delete: apaga respostas, sínteses e sínteses por pergunta, depois a entrevista. **Não** apaga `entrevista_persona_status` nem `sinteses_gerais_entrevista`. | SELECT + DELETE `respostas_entrevista`, `sinteses_entrevista`, `sinteses_perguntas`, `entrevistas`; escopo user_id | **Nenhum chamador** em `src` (substituído por `soft_delete`) |
| `grupos_da_entrevista(entrevista_id) -> list[str]` | 717 | Lista os valores distintos da coluna texto `persona.grupo` das personas que têm status na entrevista. | SELECT `personas` JOIN `entrevista_persona_status`; sem escopo | `entrevista_service.py` |
| `criar_status_persona(entrevista_id, persona_id, persona_nome)` | 730 | Insere um status `processando` com `iniciado_em=now` e faz `flush`. | INSERT `entrevista_persona_status` | `entrevista_service.py` |
| `atualizar_status_persona(entrevista_id, persona_id, status, erro=None)` | 745 | Atualiza o status, `concluido_em=now` e o erro (opcional). Usa `scalar_one_or_none`, que lança erro se houver duplicidade. | SELECT + UPDATE `entrevista_persona_status` | `entrevista_service.py` |
| `status_personas(entrevista_id) -> list[EntrevistaPersonaStatus]` | 761 | Lista os status por persona ordenados por `iniciado_em`. | SELECT `entrevista_persona_status` | **Nenhum chamador** em `src` |
| `inserir_respostas(entrevista_id, persona_id, respostas)` | 773 | Insere uma linha por resposta (`bloco` padrão "Geral") com `sem_nul` nos textos do LLM e faz `flush`. | INSERT `respostas_entrevista` | `entrevista_service.py` |
| `blocos(entrevista_id) -> list[str]` | 792 | Lista os blocos distintos das respostas. | SELECT DISTINCT `respostas_entrevista` | `sintese_service.py` |
| `respostas_por_bloco(entrevista_id, bloco, limit=200) -> list[dict]` | 801 | Devolve pergunta, resposta, persona_id e persona_nome (fallback "Persona") via OUTER JOIN, limitado a `limit`. | SELECT `respostas_entrevista` LEFT JOIN `personas`; sem escopo | `sintese_service.py` |
| `respostas_paginadas(entrevista_id, bloco, limit=50, offset=0, user_id=None)` | 829 | Verifica a posse (`user_id`; com `None`, a comparação `user_id = NULL` não casa). Pagina as respostas com nome e dados da persona e filtra por bloco quando ele é diferente de "Todos". | SELECT `entrevistas` + SELECT `respostas_entrevista` LEFT JOIN `personas` | **Nenhum chamador** em `src` |
| `count_respostas(entrevista_id, user_id=None) -> int` | 870 | Verifica a posse (opcional) e conta as respostas. | SELECT COUNT `respostas_entrevista` | **Nenhum chamador** (`entrevista_service.py:815` diz que foi substituído) |
| `count_perguntas_distintas(entrevista_id, user_id=None) -> int` | 889 | Verifica a posse (opcional) e conta as perguntas distintas. | SELECT COUNT DISTINCT `respostas_entrevista` | **Nenhum chamador** |
| `respostas_por_persona(entrevista_id, user_id=None) -> list[dict]` | 909 | Verifica a posse (opcional). Faz duas queries: as respostas (com projeção enxuta) e as personas distintas (id, nome, dados). Junta tudo em memória e ordena por (persona_nome, criado_em). | SELECT `entrevistas`, `respostas_entrevista`, `personas` | `entrevista_service.py`, `sintese_service.py` |
| `dados_para_pdf(entrevista_id, user_id=None)` | 968 | Lê a entrevista do dono (não filtra `deletado_em`), as respostas enriquecidas ordenadas por nome e data, as sínteses por bloco e as sínteses por pergunta. Devolve a tupla `(entrevista_dict, respostas, sinteses, sinteses_perguntas)`, ou `(None, [], [], [])`. | SELECT `entrevistas`, `respostas_entrevista` LEFT JOIN `personas`, `sinteses_entrevista`, `sinteses_perguntas` | `entrevista_service.py` |

#### Classe `SQLAlchemySinteseRepository`
Repositório das sínteses (`sinteses_entrevista`, `sinteses_perguntas`, `sinteses_gerais_entrevista`), acessado como `uow.sinteses`. O padrão dos métodos `salvar_*` é um upsert lógico: DELETE seguido de INSERT.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 1020 | Guarda a sessão. | nenhum | `unit_of_work.py` |
| `get_sinteses(entrevista_id, user_id=None)` | 1023 | Verifica a posse (opcional) e devolve as sínteses por bloco como domínio. | SELECT `entrevistas` + `sinteses_entrevista` | `sintese_service.py` |
| `get_sinteses_e_citacoes(entrevista_id, user_id=None)` | 1043 | Lê a tabela uma única vez e devolve `({bloco: sintese}, {bloco: [citacoes]})`. | SELECT `entrevistas` + `sinteses_entrevista` | `entrevista_service.py` |
| `salvar_sintese(entrevista_id, bloco, sintese, citacoes=None)` | 1073 | Apaga a síntese existente do (entrevista, bloco), insere a nova (citações em JSON) e faz `flush`. | DELETE + INSERT `sinteses_entrevista`; sem escopo | `sintese_service.py` |
| `get_citacoes(entrevista_id, user_id=None) -> dict` | 1094 | Devolve `{bloco: [citacoes]}`. | SELECT `entrevistas` + `sinteses_entrevista` | **Nenhum chamador** (fundido em `get_sinteses_e_citacoes`) |
| `salvar_sintese_pergunta(entrevista_id, bloco, pergunta, sintese)` | 1117 | Apaga a linha do (entrevista, pergunta), insere a nova e faz `flush`. | DELETE + INSERT `sinteses_perguntas` | `sintese_service.py` |
| `get_sinteses_perguntas(entrevista_id, user_id=None)` | 1138 | Verifica a posse (opcional) e lista as sínteses por pergunta ordenadas por (bloco, criado_em). | SELECT `entrevistas` + `sinteses_perguntas` | `entrevista_service.py`, `sintese_service.py` |
| `salvar_sintese_geral(entrevista_id, payload)` | 1160 | Apaga a síntese geral da entrevista, insere o novo payload (JSON) e faz `flush`. | DELETE + INSERT `sinteses_gerais_entrevista` | `sintese_service.py` |
| `get_sintese_geral(entrevista_id) -> dict\|None` | 1175 | Lê o `payload` e aplica `safe_json_load`. Usa `scalar_one_or_none`, que lança erro se houver duas linhas. | SELECT `sinteses_gerais_entrevista`; sem escopo | `entrevista_service.py` |

#### Classe `SQLAlchemySettingRepository`
Repositório chave/valor `personas.settings`, acessado como `uow.settings`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session)` | 1188 | Guarda a sessão. | nenhum | `unit_of_work.py` |
| `get(key, default=None) -> str\|None` | 1191 | Faz `session.get` pela PK. Se a linha ou o valor for nulo, devolve `default`. | SELECT `settings`; global (sem tenant) | `settings_service.py` |
| `set(key, value)` | 1195 | Upsert via `session.merge`. | SELECT + INSERT/UPDATE `settings` (no flush); global | `settings_service.py` |

---

### `pkg/adapters/persistence/sql_functions.py`
> Fonte única da DDL da função `personas.f_resultado_entrevista(p_entrevista_id varchar) RETURNS jsonb` (LANGUAGE sql, STABLE). Quem usa esse texto são a migration `l2f3a4b5c6d7` e o `conftest` dos testes. O módulo não tem funções Python, só duas constantes.

| Constante | Linha | Conteúdo | Usada por |
|---|---|---|---|
| `F_RESULTADO_ENTREVISTA` | 16 | `CREATE OR REPLACE FUNCTION`. Monta um `jsonb` com: `entrevista` (linha não excluída), `respostas` (com `persona_nome` via LEFT JOIN, ordenadas por nome e data), `personas` distintas (id, nome, dados), `sinteses`, `sinteses_perguntas` (ordenadas por bloco e data) e `sintese_geral` (payload, `LIMIT 1`). Sem filtro de tenant. | `alembic/versions/l2f3a4b5c6d7_create_f_resultado_entrevista.py` (upgrade), conftest dos testes |
| `F_RESULTADO_ENTREVISTA_DROP` | 70 | `DROP FUNCTION IF EXISTS personas.f_resultado_entrevista(varchar)` | migration `l2f3a4b5c6d7` (downgrade) |

Na execução, quem consome a função é `SQLAlchemyEntrevistaRepository.resultado_agregado`.

---

### `pkg/adapters/persistence/tenant_resolution.py`
> Resolve o tenant pelo dono da linha (`public.users.tenant_id` WHERE `id = user_id`). É a rede de segurança das escritas sem request HTTP, como o callback da orquestração. Substitui o antigo fallback `or DEV_TENANT_ID`. O `user_id` é `public.users.id`, e não `keycloak_id`.

#### Funções do módulo
| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `tenant_do_dono(session, user_id) -> str\|None` | 34 | Sem `user_id`, devolve `None`. Com `user_id`, roda `SELECT tenant_id FROM public.users WHERE id=:user_id LIMIT 1` dentro de `session.begin_nested()` (SAVEPOINT), para que um erro de SQL não aborte a transação de escrita em curso. Em caso de exceção, faz `logger.exception` e devolve `None`. Se a linha estiver ausente ou o tenant for nulo, faz `warning` e devolve `None`. | SELECT `public.users` (SAVEPOINT na sessão da UoW) | `repositories.py:SQLAlchemyPersonaRepository._tenant_efetivo`, `repositories.py:SQLAlchemyPreviewRepository.salvar` |

---

### `pkg/adapters/persistence/unit_of_work.py`
> Implementa o port `UnitOfWork`: uma transação sobre uma `AsyncSession`, que é compartilhada por todos os repositórios. O `users` (UserDirectory) usa sessões próprias, fora da transação.

#### Classe `SQLAlchemyUnitOfWork`
Context manager assíncrono que expõe `personas`, `grupos`, `previews`, `entrevistas`, `sinteses`, `settings` e `users`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session_factory)` | 26 | Guarda a fábrica e cria `self.users = SQLAlchemyUserDirectory(factory)`. | nenhum | `dependencies.py:get_uow` |
| `__aenter__()` | 30 | Abre uma sessão nova e instancia os seis repositórios sobre ela. | Abre a sessão (a conexão é obtida de forma lazy, na primeira query) | `async with uow` / `async with uow_factory()` em `application/*_service.py` |
| `__aexit__(exc_type, exc, tb)` | 40 | Se houve exceção, faz `rollback`. Em todos os casos, fecha a sessão. Sem `commit()` explícito, o `close` descarta as escritas pendentes (rollback implícito). Não suprime a exceção. | DB: ROLLBACK/close | runtime (`async with`) |
| `commit()` | 45 | `session.commit()`. | DB: COMMIT | `application/` (persona, grupo, preview, entrevista, sintese, settings, orquestracao, persona_generation) |

---

### `pkg/adapters/persistence/user_directory.py`
> Implementa o port `UserDirectory`, com consultas cross-schema em `public.mjv_customer_assignments`. Cada método abre a própria sessão (só leitura, sem commit) e tolera falhas devolvendo `None` ou `False`. O `user_id` é `public.users.id`, vindo de `x-user-sub`.

#### Classe `SQLAlchemyUserDirectory`
| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(session_factory)` | 33 | Guarda a fábrica em `self._sf`. | nenhum | `unit_of_work.py:__init__`, `adapters/http/auth.py` (provider do diretório) |
| `mjv_atribuido(user_id, customer_id) -> bool` | 36 | Com algum argumento vazio, devolve False. Caso contrário, roda `SELECT 1 ... WHERE mjv_user_id = CAST(:sub AS uuid) AND customer_id = CAST(:customer AS uuid) LIMIT 1`. Qualquer exceção (por exemplo, um valor que não é UUID) vira False, o que nega o acesso. | SELECT `public.mjv_customer_assignments` (sessão própria) | `adapters/http/auth.py:117` |
| `customer_default_mjv(user_id) -> str\|None` | 64 | Devolve o customer atribuído mais recente (`ORDER BY assigned_at DESC LIMIT 1`). Em caso de erro, devolve `None`. | SELECT `public.mjv_customer_assignments` (sessão própria) | `adapters/http/auth.py:123` |

Observação: `auth.py` envolve as duas chamadas em `except OperationalError` para responder 503. Como os dois métodos capturam `Exception` e devolvem False ou None, esse 503 é inalcançável pela leitura do código. Uma falha de banco vira 403 (member com customer) ou cai no tenant próprio (sem customer).

---

### Diagramas

#### Modelo de dados (schema `personas` + referências em `public`)

```mermaid
erDiagram
    GRUPOS_PERSONA ||--o{ PERSONAS : "grupo_id"
    ENTREVISTAS ||--o{ RESPOSTAS_ENTREVISTA : "entrevista_id"
    ENTREVISTAS ||--o{ SINTESES_ENTREVISTA : "entrevista_id"
    ENTREVISTAS ||--o{ SINTESES_PERGUNTAS : "entrevista_id"
    ENTREVISTAS ||--o| SINTESES_GERAIS_ENTREVISTA : "entrevista_id"
    ENTREVISTAS ||--o{ ENTREVISTA_PERSONA_STATUS : "entrevista_id"
    PERSONAS ||--o{ RESPOSTAS_ENTREVISTA : "persona_id"
    PERSONAS ||--o{ ENTREVISTA_PERSONA_STATUS : "persona_id"
    PUBLIC_USERS ||--o{ PERSONAS : "user_id"
    PUBLIC_USERS ||--o{ GRUPOS_PERSONA : "user_id"
    PUBLIC_USERS ||--o{ ENTREVISTAS : "user_id"
    PUBLIC_USERS ||--o{ PREVIEW_PERSONAS : "user_id"
    PUBLIC_USERS ||--o{ MJV_CUSTOMER_ASSIGNMENTS : "mjv_user_id"

    GRUPOS_PERSONA {
        string id PK
        text label
        string tipo
        text_array tags
        text attributes
        text briefing
        uuid user_id
        string tenant_id
        string criado_em
    }
    PERSONAS {
        string id PK
        text nome
        text dados
        text grupo
        string grupo_id
        text prompt_simulacao
        uuid user_id
        string tenant_id
    }
    ENTREVISTAS {
        string id PK
        text nome
        string status
        int total_personas
        int processadas
        text roteiro
        uuid user_id
        string tenant_id
        string deletado_em
    }
    RESPOSTAS_ENTREVISTA {
        string id PK
        string entrevista_id
        string persona_id
        text bloco
        text pergunta
        text resposta
    }
    SINTESES_ENTREVISTA {
        string id PK
        string entrevista_id
        text bloco
        text sintese
        text citacoes
    }
    SINTESES_PERGUNTAS {
        string id PK
        string entrevista_id
        text bloco
        text pergunta
        text sintese
    }
    SINTESES_GERAIS_ENTREVISTA {
        string id PK
        string entrevista_id
        text payload
    }
    ENTREVISTA_PERSONA_STATUS {
        string id PK
        string entrevista_id
        string persona_id
        string status
        string iniciado_em
        string concluido_em
        text erro
    }
    PREVIEW_PERSONAS {
        string id PK
        text perfil
        text instrucoes
        uuid user_id
        string tenant_id
    }
    SETTINGS {
        string key PK
        text value
    }
    PUBLIC_USERS {
        uuid id PK
        uuid tenant_id
    }
    MJV_CUSTOMER_ASSIGNMENTS {
        uuid mjv_user_id
        uuid customer_id
        timestamp assigned_at
    }
```

#### Ciclo da Unit of Work (escrita de persona com resolução de tenant)

```mermaid
sequenceDiagram
    participant Svc as PersonaService
    participant UoW as SQLAlchemyUnitOfWork
    participant SF as async_sessionmaker
    participant Repo as SQLAlchemyPersonaRepository
    participant TR as tenant_do_dono
    participant PG as PostgreSQL

    Svc->>UoW: async with uow
    UoW->>SF: session_factory()
    SF-->>UoW: AsyncSession nova
    UoW->>UoW: instancia personas, grupos, previews, entrevistas, sinteses, settings
    Svc->>Repo: criar(persona)
    Repo->>Repo: persona_to_orm e _tenant_efetivo
    alt persona.tenant_id informado pelo request
        Repo->>Repo: usa o tenant do request
    else tenant ausente
        Repo->>TR: tenant_do_dono(session, user_id)
        TR->>PG: SAVEPOINT e SELECT tenant_id FROM public.users
        alt usuario encontrado
            PG-->>TR: tenant_id
            TR-->>Repo: tenant_id
        else ausente ou erro SQL
            TR->>PG: ROLLBACK TO SAVEPOINT
            TR-->>Repo: None
            Repo-->>Svc: raise TenantNaoResolvido
        end
    end
    Repo->>PG: INSERT personas.personas (flush)
    Svc->>UoW: commit()
    UoW->>PG: COMMIT
    Svc->>UoW: saida do bloco async with
    alt excecao dentro do bloco
        UoW->>PG: ROLLBACK
    end
    UoW->>SF: session.close()
```

#### Acesso fora da UoW (auth MJV e health)

```mermaid
flowchart TD
    A["auth.py: request de usuario MJV"] --> C{"x-customer-id presente?"}
    C -- "sim, mjv-admin" --> X["usa o customer sem consultar o banco"]
    C -- "sim, mjv-member" --> D["mjv_atribuido: SELECT public.mjv_customer_assignments (sessao propria)"]
    C -- "nao" --> E["customer_default_mjv: SELECT ORDER BY assigned_at DESC (sessao propria)"]
    D --> F{"linha encontrada?"}
    F -- "sim" --> H["tenant efetivo = customer_id"]
    F -- "nao, erro ou nao-UUID" --> G["HTTP 403"]
    E --> I{"customer encontrado?"}
    I -- "sim" --> H2["tenant efetivo = customer default"]
    I -- "nao ou erro" --> K2["segue para x-tenant-id (tenant proprio)"]
    J["health.py"] --> K["database.get_session: SELECT 1, commit/rollback/close"]
```

---

<a id="parte-6"></a>

## Parte 6 — Boot, configuração, DI e adapters de infraestrutura

Escopo: `pkg/main.py`, `pkg/config.py`, `pkg/dependencies.py`, `pkg/adapters/__init__.py`, `pkg/adapters/http/{__init__,auth,error_handlers,sse,schemas}.py`, `pkg/adapters/llm/*.py`, `pkg/adapters/messaging/*.py`, `pkg/adapters/pdf/*.py`, `pkg/adapters/usage/*.py` e os scripts `scripts/export_setup_correlation_pairs.py`, `scripts/migrations/reaccent_comportamentais.py`, `scripts/smoke_persona_token_usage.py`, `scripts/smoke_quali_token_usage.py`. Commit de referência `e73c36ef` (develop).

---

### `pkg/main.py`
> Ponto de entrada ASGI: configura o logging, define o `lifespan` (log das settings no startup; fecha engine do banco, Redis e cliente de usage no shutdown) e monta o app FastAPI com GZip, handlers de erro de domínio e todos os routers sob o prefixo contratual `/personas`. Depende de `fastapi`, `adapters.http.error_handlers`, `adapters.http.routes.*`, `adapters.persistence.database`, `config`, `adapters.messaging`, `adapters.usage`.

Constantes/efeitos de módulo: `logging.basicConfig(level=INFO, force=True)` na importação; `PREFIXO_PERSONAS = "/personas"` (contratual com o `rewritePrefix` do gateway); `app = create_app()` no import (linha 116).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `lifespan(app) -> AsyncIterator` | 46 | Context manager async do FastAPI. No startup chama `get_settings()` e loga a fonte da config (`config_source_log`), o backend do banco (`database_backend_log`, sem senha), se `AZURE_OPENAI_API_KEY` existe e o `LLM_MODEL`; qualquer exceção (config incompleta) vira só `warning` — o boot NÃO falha aqui. Após o `yield`: se a engine foi criada (`get_engine.cache_info().currsize`), faz `dispose()`; depois `close_redis_clients()` e `close_usage_client()`, ambos best-effort com `warning` em falha. | Leitura de env / AWS Secrets Manager (via `get_settings`); fecha pool do Postgres, conexão Redis e `httpx.AsyncClient` | FastAPI (parâmetro `lifespan=` em `create_app`) |
| `create_app() -> FastAPI` | 89 | Cria `FastAPI(title="Persona MJV - Camada Psicográfica", version="2.0")`, adiciona `GZipMiddleware(minimum_size=1024)`, registra os handlers de `DomainError` e inclui os routers: `health` na raiz E em `/personas`; depois `grupos`, `entrevistas`, `orquestracao` (`/personas/orquestracao`), `interno` (`/personas/interno`), `questionarios`, `pesquisas`, `settings`, `personas_grupos_stream`, `personas_gerar_stream` e por último `personas` (que tem a rota curinga `/{persona_id}` e sombrearia as demais se registrada antes). | nenhum (montagem) | `main.py` (módulo, linha 116) |
| bloco `if __name__ == "__main__"` | 119 | Execução direta: `uvicorn.run(app, host=settings.api_host, port=settings.api_port)`. | Abre socket HTTP | execução manual `python -m ...main` |

---

### `pkg/config.py`
> Configuração centralizada via `pydantic-settings`. Precedência (maior→menor): argumentos de init > AWS Secrets Manager (quando `AWS_SECRET_ARN`/`AWS_SECRET_NAME` resolvido) > variáveis de ambiente > `.env`. Os campos de bootstrap nunca são sobrescritos pelo secret. Depende de `pydantic`, `pydantic_settings`, `boto3` (import tardio).

Constante `_BOOTSTRAP_FIELDS` = `{aws_secret_arn, aws_secret_name, aws_region, aws_endpoint_url, api_host, api_port, interview_max_workers, personas_concurrency}` — filtrados da saída do secret.

#### Variáveis de ambiente / settings (`class Settings`)

`model_config`: `env_file=".env"`, `extra="ignore"`, `case_sensitive=False`.

| Variável (env/secret) | Campo | Default | Uso |
|---|---|---|---|
| `AWS_SECRET_ARN` ou `AWS_SECRET_NAME` | `aws_secret_arn` | `""` | Bootstrap. Quando preenchido, `_AwsSecretSource` busca o JSON do secret e ele vira a fonte das demais chaves. Também aparece em `config_source_log`. |
| `AWS_REGION` | `aws_region` | `"us-east-1"` | Bootstrap. Região do Secrets Manager e do client SQS (`sqs_queue.get_sqs_client`). |
| `AWS_ENDPOINT_URL` | `aws_endpoint_url` | `""` | Bootstrap. Endpoint alternativo (LocalStack/ministack) do Secrets Manager e do SQS. |
| `API_HOST` | `api_host` | `"0.0.0.0"` | Bootstrap. Host do `uvicorn.run` em `main.py`. |
| `API_PORT` | `api_port` | `5802` | Bootstrap. Porta do `uvicorn.run`. |
| `INTERVIEW_MAX_WORKERS` | `interview_max_workers` | `10` | Bootstrap. `max_workers` do `EntrevistaService` (`dependencies.get_entrevista_service`). |
| `PERSONAS_CONCURRENCY` | `personas_concurrency` | `5` | Bootstrap. Concorrência do `PersonaGenerationService`; sanitizado para `>= 1` (inválido → 3). |
| `DATABASE_URL` | `database_url` | `""` | URL do Postgres. Validada no boot: precisa começar com `postgresql`/`postgres` (o default vazio FALHA). Derivados: `async_database_url` (asyncpg, engine do app) e `sync_database_url` (Alembic). |
| `OPENAI_API_KEY` | `openai_api_key` | `""` | Chave do provider `openai` em `get_llm_client`. |
| `AZURE_OPENAI_ENDPOINT` | `azure_openai_endpoint` | `""` | Endpoint Azure (normalizado por `_normalize_endpoint`). |
| `AZURE_OPENAI_API_KEY` | `azure_openai_api_key` | `""` | Chave Azure; logado como OK/AUSENTE no lifespan. |
| `AZURE_OPENAI_API_VERSION` | `azure_openai_api_version` | `"2024-10-21"` | `api_version` do `AsyncAzureOpenAI`. |
| `LLM_PROVIDER` | `llm_provider` | `"openai"` | Seleciona `azure` ou `openai` em `get_llm_client`. |
| `LLM_MODEL` | `llm_model` | `"gpt-5.4"` | Modelo (ou deployment Azure) do `OpenAILLMClient`. |
| `API_APP_INTERNAL_URL` / `api_app_internal_url` / `API_APP_URL` / `api_app_url` | `api_app_internal_url` | `""` | Base do api-app para `POST /internal/llm-usage` (ledger). Os quatro aliases são necessários porque `validation_alias` desliga o nome do campo e o secret chega em minúsculas; a ordem da tupla é a precedência. Vazio FALHA no boot (`_validate_usage_sink_url`). |
| `LLM_USAGE_STRICT` | `llm_usage_strict` | `False` | Quando `True`, chamada LLM sem contexto de medição levanta `RuntimeError` em vez de só contar descarte (ligado nos testes). |
| `REDIS_HOST` | `redis_host` | `"localhost"` | Host do cliente Redis async (sobrescrito por `REDIS_URL`). |
| `REDIS_PORT` | `redis_port` | `6379` | Porta do Redis (sobrescrita por `REDIS_URL`). |
| `REDIS_URL` | `redis_url` | `""` | Se preenchido, `_derive_redis_from_url` extrai host/port e tem precedência. |
| `SQS_ORCHESTRATION_QUEUE_URL` | `sqs_orchestration_queue_url` | `""` | Fila SQS da orquestração assíncrona; vazio → `FilaNaoConfigurada` (503) no envio. |
| `INTERNAL_ORCHESTRATION_TOKEN` | `internal_orchestration_token` | `""` | Comparado com o header `x-internal-token` em `auth.verify_internal_token` (rotas `/personas/interno`). |
| `ORQUESTRACAO_TICKET_TTL_SECONDS` | `orquestracao_ticket_ttl_seconds` | `1800` | TTL do ticket SSE reutilizável do job assíncrono (`JobTicketService`). |
| `ORQUESTRACAO_STREAM_POLL_SECONDS` | `orquestracao_stream_poll_seconds` | `2.0` | Intervalo de polling do estado do job no Redis (`OrquestracaoStreamService`). |
| `SSE_TICKET_SECRET` | `sse_ticket_secret` | `""` | Segredo HS256 dos tickets SSE (grupos, gerar-direto, orquestração). Fallback para `JWT_SECRET_PERSONAS`. |
| `SSE_TICKET_TTL_SECONDS` | `sse_ticket_ttl_seconds` | `45` | TTL do ticket do stream de grupos (`GruposStreamService`). |
| `SSE_HEARTBEAT_INTERVAL_SECONDS` | `sse_heartbeat_interval_seconds` | `20` | Heartbeat dos streams (`GruposStreamService` e `sse_response(heartbeat=...)` em `personas.py`, `personas_gerar_stream.py`, `orquestracao.py`). |
| `GERAR_DIRETO_TICKET_TTL_SECONDS` | `gerar_direto_ticket_ttl_seconds` | `120` | TTL do ticket de uso único de gerar-direto (`GerarDiretoStreamService`). |
| `PESQUISA_SETUP_TTL_SECONDS` | `pesquisa_setup_ttl_seconds` | `604800` (7 dias) | TTL de segurança da chave `pesquisa_setup:{id}` (`PesquisaSetupStore`). |
| `JWT_SECRET_PERSONAS` | `jwt_secret_personas` | `""` | Usado apenas como fallback de `sse_ticket_secret`. |

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_load_aws_secret(name, region, endpoint_url="") -> dict` | 32 | Importa `boto3` (ImportError explicativo se ausente), cria client `secretsmanager` (com `endpoint_url` opcional), chama `get_secret_value(SecretId=name)` e devolve `json.loads(SecretString)`. Falha da AWS vira `RuntimeError("Falha ao buscar secret ...")`. | HTTP AWS Secrets Manager | `_AwsSecretSource.__call__` |
| `_with_driver(url, driver) -> str` | 319 | Troca o scheme por `postgresql+{driver}://` (ou `postgresql://` se `driver` vazio); URL sem `://` volta intacta. | nenhum | `Settings.async_database_url`, `Settings.sync_database_url` |
| `get_settings() -> Settings` | 328 | `@lru_cache`: instancia `Settings()` uma vez por processo (exceção não é cacheada). | env/.env/Secrets Manager (no 1º acesso) | `main.py:lifespan`, `dependencies.py` (10 usos), `auth.py:verify_internal_token`, `redis_provider.py`, `sqs_queue.py`, `persistence/database.py`, rotas `interno/orquestracao/personas/personas_gerar_stream/settings`, script `reaccent_comportamentais.py` |

#### Classe `_AwsSecretSource(PydanticBaseSettingsSource)`
Fonte customizada que injeta as chaves do AWS Secret quando o ARN está resolvido por env ou `.env`.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(settings_cls, env_source, dotenv_source)` | 82 | Guarda as fontes env e dotenv para resolver o bootstrap. | nenhum | `Settings.settings_customise_sources` |
| `get_field_value(field, field_name)` | 87 | Contrato da base; sempre `(None, field_name, False)` (a fonte trabalha só via `__call__`). | nenhum | pydantic-settings |
| `_bootstrap() -> dict` | 90 | Junta as saídas de dotenv e env (env vence) com chaves em minúsculas; erros de fonte são ignorados. | Lê env/.env | `__call__` |
| `__call__() -> dict` | 102 | Resolve ARN (`aws_secret_arn`/`aws_secret_name` do bootstrap ou `os.environ`); sem ARN devolve `{}`. Com ARN, resolve região (default `us-east-1`) e endpoint, carrega o secret e devolve as chaves em minúsculas exceto `_BOOTSTRAP_FIELDS`. | HTTP Secrets Manager (via `_load_aws_secret`) | pydantic-settings ao instanciar `Settings` |

#### Classe `Settings(BaseSettings)`
Settings validadas do serviço (campos na tabela acima).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sanitize_concurrency(v) -> int` (field_validator `personas_concurrency`, before) | 222 | `max(1, int(v))`; valor não conversível → `3`. | nenhum | pydantic (validação) |
| `_validate_database_backend() -> Settings` (model_validator after) | 229 | Exige `database_url` iniciando com `postgresql`/`postgres`, senão `ValueError` com os 30 primeiros caracteres. Aplica fallback `sse_ticket_secret = jwt_secret_personas` quando o primeiro está vazio. | nenhum | pydantic (validação) |
| `_validate_usage_sink_url() -> Settings` (model_validator after) | 244 | `ValueError` se `api_app_internal_url` vazio/branco — falha no boot porque a publicação de uso é fail-open. | nenhum | pydantic (validação) |
| `_derive_redis_from_url() -> Settings` (model_validator after) | 257 | Se `redis_url` preenchido, sobrescreve `redis_host`/`redis_port` com hostname/port parseados. | nenhum | pydantic (validação) |
| `db_backend` (property) | 273 | Sempre `"postgresql"`. | nenhum | sem chamador no pacote |
| `database_backend_log` (property) | 277 | `"postgresql (host:port/path)"` sem credenciais (porta default 5432). | nenhum | `main.py:lifespan` |
| `config_source_log` (property) | 283 | `"AWS Secret Manager (secret: <arn>)"` ou `"environment / .env"`. | nenhum | `main.py:lifespan` |
| `async_database_url` (property) | 289 | `_with_driver(database_url, "asyncpg")`. | nenhum | `persistence/database.py` |
| `sync_database_url` (property) | 294 | `_with_driver(database_url, "")`. | nenhum | `persistence/database.py`, `alembic/env.py` |
| `settings_customise_sources(...)` (classmethod) | 299 | Define a ordem das fontes: init > `_AwsSecretSource` > env > dotenv > file secrets. | nenhum | pydantic-settings |

---

### `pkg/dependencies.py`
> Composition root: fábricas que amarram implementações concretas (SQLAlchemy UoW, OpenAI, Redis, SQS, usage client) aos services da camada de aplicação. Usadas pelas rotas via `Depends(...)` e trocáveis por `app.dependency_overrides` nos testes. Imports tardios de `adapters.messaging` dentro das fábricas.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_settings_dep() -> Settings` | 35 | Wrapper de `get_settings()` para uso em `Depends`. | nenhum | sem chamador no pacote |
| `get_uow() -> UnitOfWork` | 39 | Novo `SQLAlchemyUnitOfWork(get_sessionmaker())`. | DB (sessões ao usar) | fábricas deste módulo (passado como instância ou como callable) |
| `get_llm() -> LLMClient` | 43 | `get_llm_client(settings, usage_sink=get_usage_client(settings.api_app_internal_url))` — liga o sink singleton de consumo. Pode levantar `ProviderNaoConfigurado` (→422). | Cria cliente OpenAI/Azure (sem I/O até a chamada) | rotas `entrevistas.py`, `personas.py`, `personas_gerar_stream.py`, `questionarios.py` |
| `get_persona_service() -> PersonaService` | 52 | `PersonaService(get_uow())`. | DB | `routes/personas.py` |
| `get_grupos_stream_service() -> GruposStreamService` | 56 | Monta com Redis async, `get_uow` (factory), `sse_ticket_secret`, `sse_ticket_ttl_seconds`, `sse_heartbeat_interval_seconds`. | Redis | `get_grupo_service`, `routes/grupos.py`, `routes/personas_grupos_stream.py` |
| `get_gerar_direto_stream_service() -> GerarDiretoStreamService` | 69 | Monta com Redis async, `sse_ticket_secret`, `gerar_direto_ticket_ttl_seconds`. | Redis | `routes/personas.py`, `routes/personas_gerar_stream.py` |
| `get_pesquisa_setup_store()` | 80 | `PesquisaSetupStore(redis, ttl_seconds=pesquisa_setup_ttl_seconds)`. | Redis | `routes/pesquisas.py`, `routes/entrevistas.py` |
| `get_grupo_service() -> GrupoService` | 92 | `GrupoService(get_uow(), get_grupos_stream_service())`. | DB, Redis | `routes/grupos.py`, `get_grupo_service_factory` |
| `get_grupo_service_factory() -> Callable[[], GrupoService]` | 96 | Devolve o próprio construtor `get_grupo_service`, para a rota de roteiro só montar o serviço quando o foco exige ler o grupo. | nenhum | `routes/questionarios.py` |
| `get_preview_service() -> PreviewService` | 105 | `PreviewService(get_uow())`. | DB | `routes/personas.py` |
| `get_persona_generation_service() -> PersonaGenerationService` | 109 | `PersonaGenerationService(get_uow, concurrency=personas_concurrency)`. | DB | `routes/personas.py`, `routes/personas_gerar_stream.py` |
| `get_entrevista_service() -> EntrevistaService` | 113 | `EntrevistaService(get_uow(), get_uow, max_workers=interview_max_workers)`. | DB | `routes/entrevistas.py` |
| `get_sintese_service() -> SinteseService` | 119 | `SinteseService(get_uow)`. | DB | `routes/entrevistas.py` |
| `get_questionario_service() -> QuestionarioService` | 123 | `QuestionarioService()` sem dependências. | nenhum | `routes/questionarios.py` |
| `get_settings_service() -> SettingsService` | 127 | `SettingsService(get_uow(), get_settings())`. | DB | `routes/settings.py` |
| `get_orquestracao_service() -> OrquestracaoService` | 131 | `OrquestracaoService(build_orchestration_queue(), RedisJobStore(redis), get_uow)`. | SQS, Redis, DB | `routes/orquestracao.py`, `routes/interno.py` |
| `get_job_ticket_service() -> JobTicketService` | 143 | `JobTicketService(ticket_secret=sse_ticket_secret, ticket_ttl=orquestracao_ticket_ttl_seconds)`. | nenhum | `routes/orquestracao.py` |
| `get_orquestracao_stream_service() -> OrquestracaoStreamService` | 151 | `OrquestracaoStreamService(RedisJobStore(redis), poll_seconds=orquestracao_stream_poll_seconds)`. | Redis | `routes/orquestracao.py` |

---

### `pkg/adapters/__init__.py` e `pkg/adapters/http/__init__.py`
> Apenas docstrings de pacote ("Adapters: implementações concretas dos ports..." e "Adapter HTTP: FastAPI (único lugar que conhece HTTP)"). Sem código.

---

### `pkg/adapters/http/auth.py`
> Dependências FastAPI de autenticação/autorização em modelo "gateway trust": **não há validação de JWT/JWKS neste serviço** — o gateway valida o token (RS256, emissor único) e propaga claims como headers `x-user-sub` (= `public.users.id`), `x-user-email`, `x-user-name`, `x-app-roles`, `x-tenant-id`, `x-customer-id`. Este módulo resolve o tenant efetivo (com consulta ao `UserDirectory` só no ramo MJV) e valida o token interno das rotas `/interno`. Depende de `fastapi`, `sqlalchemy.exc.OperationalError`, `persistence.user_directory.SQLAlchemyUserDirectory`, `config`.

Constantes: `MSG_SERVICO_INDISPONIVEL = "Serviço temporariamente indisponível"`; `MJV_ADMIN_ROLE = "mjv-admin"`; `MJV_ROLES = {"mjv-admin", "mjv-member"}`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_user_directory() -> UserDirectory` | 40 | Seam de composição: `SQLAlchemyUserDirectory(get_sessionmaker())`. | DB (ao consultar) | `Depends` em `get_current_user` e `get_resolved_tenant_id` |
| `get_current_user(request, directory) -> CurrentUser` | 45 | Exige `x-user-sub` (senão 401 "Não autenticado"); monta `CurrentUser` com `email`/`name` dos headers, `picture=None` e `tenant_id` de `_resolve_tenant_id`. | DB (só ramo MJV) | `routes/grupos.py` (5×), `routes/settings.py` |
| `get_current_user_id(request) -> str` | 61 | Devolve `x-user-sub` aparado; ausente → 401. Não toca o banco. | nenhum | rotas `personas.py`, `entrevistas.py`, `pesquisas.py`, `questionarios.py`, `personas_gerar_stream.py` etc. (~40 usos) |
| `_resolve_tenant_id(request, directory) -> str` | 76 | Sem `x-user-sub` → 401. Lê roles de `x-app-roles` (CSV). Se MJV: com `x-customer-id` → `mjv-admin` aceita direto; `mjv-member` exige `directory.mjv_atribuido(sub, customer)` senão 403; sem customer → `directory.customer_default_mjv(sub)`; `OperationalError` → 503 opaco. Se nada resolveu (ou não-MJV) → `x-tenant-id`; ausente → 401 "Tenant não determinado". Sem tenant default. | DB (só ramo MJV) | `get_current_user`, `get_resolved_tenant_id` |
| `get_resolved_tenant_id(request, directory) -> str` | 136 | Dependency fina sobre `_resolve_tenant_id`. | DB (só ramo MJV) | rotas `personas.py`, `pesquisas.py`, `entrevistas.py`, `questionarios.py` etc. (~22 usos) |
| `verify_internal_token(request) -> None` | 144 | Compara `x-internal-token` com `settings.internal_orchestration_token`; ausente ou diferente → 401 "Token interno inválido". Obs.: se o setting estiver vazio, um header vazio é rejeitado pelo `not token`. | nenhum | `routes/interno.py` (dependência do router) |

---

### `pkg/adapters/http/error_handlers.py`
> Tradução única de `DomainError` → resposta HTTP JSON. Depende de `domain.errors`.

Mapa `_ERROR_STATUS`: `PersonaNaoEncontrada`/`GrupoNaoEncontrado`/`EntrevistaNaoEncontrada`/`PreviewNaoEncontrado` → 404; `QuantidadeInvalida`/`PayloadVazio` → 400; `RoteiroVazio`/`ProviderNaoConfigurado`/`RegraDominio` → 422; `TicketInvalido` → 401; `TicketDeOutroJob` → 403; `DependenciaIndisponivel`/`FilaNaoConfigurada` → 503; `FalhaAoPublicar` → 502; `PersonaEmEntrevistaAtiva` → 409; `TenantNaoResolvido` → 500. Não mapeado → 400.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `register_error_handlers(app) -> None` | 48 | Registra `@app.exception_handler(DomainError)`. | nenhum | `main.py:create_app` |
| `domain_error_handler(_, exc) -> JSONResponse` (aninhada) | 50 | Status pelo mapa via `type(exc)` exato (subclasses não mapeadas caem em 400). `PersonaEmEntrevistaAtiva` → 409 com `detail` dict `{message, personas_bloqueadas, entrevistas_ativas}`; demais → `{"detail": "<NomeDaClasse>: <mensagem>"}`. | nenhum | FastAPI ao capturar `DomainError` |

---

### `pkg/adapters/http/sse.py`
> Ponte SSE: envolve um async generator num `StreamingResponse` resiliente com heartbeat `: ping`, detecção de desconexão, conversão de exceção em evento `data: {"tipo":"erro"}` e headers anti-buffering (`Cache-Control: no-cache`, `X-Accel-Buffering: no`).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_sse_erro(mensagem) -> str` | 22 | Formata `data: {"tipo":"erro","mensagem":...}\n\n` (ensure_ascii=False). | nenhum | `_wrap` |
| `_cliente_desconectou(request) -> bool` | 26 | `False` se não há `request`; senão `await request.is_disconnected()`. | Lê estado da conexão ASGI | `_wrap` |
| `_evento_pronto(next_task, heartbeat) -> bool` | 32 | Sem heartbeat espera a task; com heartbeat usa `asyncio.wait(timeout=heartbeat)` e devolve se terminou. Nunca cancela a task pendente (evita matar chamada LLM longa). | nenhum | `_wrap` |
| `_encerrar_pendente(next_task) -> None` | 47 | Cancela e aguarda a task pendente, suprimindo `CancelledError`/`Exception`. | nenhum | `_wrap` (finally) |
| `_wrap(agen, request, heartbeat) -> AsyncGenerator[str]` | 57 | Loop: cria task do próximo `__anext__`; se estourou o heartbeat, checa desconexão (break) ou emite `: ping`; senão rende o chunk (`StopAsyncIteration` encerra) e checa desconexão. Exceção do gerador vira `_sse_erro`. No `finally` cancela a pendente e depois `agen.aclose()` (garante os `finally` do gerador interno, ex.: encerramento da chave de setup). | nenhum direto (os do gerador envolvido) | `sse_response` |
| `sse_response(agen, request=None, *, heartbeat=None) -> StreamingResponse` | 101 | `StreamingResponse(_wrap(...), media_type="text/event-stream", headers=_SSE_HEADERS)`. | Streaming HTTP | `routes/personas.py` (3×), `routes/entrevistas.py` (3×), `routes/personas_gerar_stream.py`, `routes/orquestracao.py` |

---

### `pkg/adapters/http/schemas.py`
> DTOs Pydantic da borda HTTP. Reexporta `PersonaDetalheResponse` de `application.geracao.schemas_v3`.

#### Modelos Pydantic

| Modelo | Linha | Campos | Observações / usado em |
|---|---|---|---|
| `CurrentUser` | 21 | `sub: str`; `email: str = ""`; `name: str = ""`; `picture: Optional[str] = None`; `tenant_id: str` (obrigatório) | Identidade do gateway; `auth.py`, `routes/grupos.py` |
| `HealthStatus` | 37 | `service: str`; `status: Literal["ok","degraded","down"]`; `timestamp: str` | `routes/health.py` |
| `ReadinessStatus(HealthStatus)` | 43 | + `checks: Dict[str, Literal["ok","down"]]` | `routes/health.py` |
| `PersonaSavePayload` | 49 | `nome: str`; `dados: dict` | `routes/personas.py` |
| `GeradorPayload` | 54 | `quantidade: int`; `instrucoes: str`; `grupo`, `grupo_id`: `Optional[str]`; `atributos: Optional[Dict[str, Any]]`; `contexto_produto`, `perfil_personas`, `nome_grupo`, `tipo_publico`: `Optional[str]` | `routes/personas.py` |
| `AtributosPayload` | 66 | `quantidade: int`; `instrucoes: str`; `tipo_publico`, `nome_grupo`, `perfil_personas`, `contexto_produto`: `Optional[str]` | `routes/personas.py` |
| `GrupoPersonaPayload` | 75 | `label: str` (min 1); `tipo: Literal["b2b","b2c"]`; `description: Optional[str]`; `tags: Optional[List[str]]`; `attributes: Optional[Union[List[Dict], Dict]]`; `participantes: Optional[int]`; `briefing: Optional[Dict]` | `routes/grupos.py` |
| `GrupoPersonaUpdatePayload` | 85 | `label: Optional[str]` (min 1); `description`; `tags`; `attributes: Optional[Dict]` | `routes/grupos.py` |
| `PreviewUpdatePayload` | 92 | `perfil: Dict[str, Any]` | `routes/personas.py` |
| `AtualizarGrupoPayload` | 96 | `grupo: Optional[str]` | `routes/personas.py` |
| `BulkDeletePayload` | 100 | `ids: List[str]` | `routes/personas.py` |
| `BulkGrupoPayload` | 104 | `ids: List[str]`; `grupo: Optional[str]` | `routes/personas.py` |
| `BulkExportPayload` | 109 | `ids: List[str]` | `routes/personas.py` |
| `StatusResponse` | 115 | `status: str`; `message: str` | sem uso no pacote |
| `BlocoRoteiroInput` | 120 | `titulo_bloco: str` (min 1); `perguntas: List[str]` (min 1) | Validator `_strip_e_exigir_nao_vazio` (linha 128): faz strip, remove vazias e levanta `ValueError("bloco sem perguntas válidas")` se nada sobra. Usado via `RoteiroEstruturadoInput` |
| `RoteiroEstruturadoInput` | 135 | `blocos: List[BlocoRoteiroInput]` (min 1) | `routes/questionarios.py`, `application/questionario_service.py`, `application/roteiro.py` |
| `IniciarEntrevistaV2Body` | 139 | `nome: str = "Pesquisa sem nome"`; `questionario: RoteiroEstruturadoInput`; `persona_ids: List[str] = []`; `pesquisa_id: Optional[str]` (adotado como `entrevista_id` se válido) | `routes/entrevistas.py` |
| `GerarEntrevistaBody(IniciarEntrevistaV2Body)` | 150 | + `objetivo: Optional[str]` | `routes/entrevistas.py` |
| `GerarQuestionarioPayload` | 154 | `objetivo: str` (min 1); `grupo_id`, `grupo_nome`: `Optional[str]`; `contexto: Optional[List[str]]`; `foco: Optional[str]` (max 200); `pesquisa_id: Optional[str]` | `routes/questionarios.py` |
| `RoteiroGeradoOut(RoteiroEstruturadoInput)` | 174 | + `foco`, `introducao`: `Optional[str]`; `guia: Optional[Dict[str, Any]]` | `routes/questionarios.py` |
| `CriarPesquisaSetupBody` | 188 | `grupo_id: Optional[str]` (só contexto de log) | `routes/pesquisas.py` |
| `PesquisaSetupResponse` | 199 | `pesquisa_id: str` | `routes/pesquisas.py` |
| `AtualizarEntrevistaPayload` | 206 | `nome: Optional[str]` (min 1); `roteiro: Optional[str]` | `routes/entrevistas.py` |
| `EntrevistaDetalheResponse` | 211 | `id: str`; `nome`, `status`, `criado_em`, `roteiro`: `Optional[str]` (obrigatórios, aceitam None); `objetivo`, `grupo`: `Optional[str] = None`; `total_personas: int = 0`; `processadas: int = 0` | sem uso no pacote |
| `TicketStreamPayload` | 223 | `tab_id: Optional[str]` | `routes/grupos.py` |
| `SettingsPayload` | 227 | `provider`, `model`: `Optional[str]`; `temperature: float`; `max_tokens: int`; `top_p: float` | `routes/settings.py` |
| `OrquestracaoPayload` | 235 | `quantidade: int`; `instrucoes: str`; `grupo`, `grupo_id`: `Optional[str]`; `atributos: Optional[Dict]`; `contexto_produto: Optional[str]` | `routes/orquestracao.py` |
| `PersonaDetalheResponse` (reexport) | 16 | Definido em `application/geracao/schemas_v3.py` | `routes/personas.py` |

---

### `pkg/adapters/llm/__init__.py`
> Reexporta `OpenAILLMClient`, `get_llm_client`, `is_reasoning_model`.

### `pkg/adapters/llm/openai_client.py`
> Adapter do port `LLMClient` sobre `AsyncOpenAI`/`AsyncAzureOpenAI`, com retries, structured output version-tolerant (Responses API para gpt-5+, `json_schema` strict ou `beta.parse` para os demais, fallback JSON manual), saneamento de byte NUL e medição de consumo publicada num `LLMUsageSink`. Depende de `openai`, `pydantic`, `config.Settings`, `application.llm_usage_context.get_llm_call_context`, `ports.LLMUsage/LLMUsageSink`, `domain.persona_dados.sem_nul/tem_nul`.

Constantes: `LLM_TIMEOUT=120`, `LLM_TEMPERATURE_DEFAULT=0.0`, `LLM_MAX_TOKENS=0` (sem limite), `LLM_RETRIES=3`, `_ESCAPE_NUL_JSON="\\u0000"`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `is_reasoning_model(model) -> bool` | 52 | True se o modelo começa com `o1`/`o3`/`o4`/`gpt-5` (não aceitam `temperature`). | nenhum | `OpenAILLMClient.is_reasoning`, `chat`, `_structured_via_chat` |
| `_normalize_endpoint(endpoint) -> str` | 60 | Corta tudo a partir de `/openai/` e garante uma `/` final. | nenhum | `get_llm_client` (Azure) |
| `_is_responses_api_model(model) -> bool` | 64 | Regex `gpt-(\d+)` com major >= 5. | nenhum | `_structured_uma_tentativa` |
| `_sanear_modelo(parsed, response_model, bruto) -> T` | 80 | Se o texto bruto não contém o escape NUL, devolve o objeto como veio; senão (ou sem bruto) faz `model_dump`, e só se `tem_nul` re-valida com `sem_nul(dump)`. | nenhum | `_structured_via_responses`, `_extrair_structured` |
| `_parse_json_response(texto) -> dict` | 99 | Remove fences markdown (```json), `json.loads`, e aplica `sem_nul` se o texto tinha o escape NUL. `JSONDecodeError` propaga. | nenhum | `_structured_via_responses`, `_extrair_structured`, `_structured_fallback_json` |
| `_strict_response_format(model_cls) -> Optional[dict]` | 113 | Usa o helper interno `openai.lib._parsing._completions.type_to_response_format_param`; se ausente devolve `None`. Percorre o schema e põe `additionalProperties: false` em todo objeto com `properties` (workaround do openai 1.58.1). | nenhum | `_structured_via_chat` |
| `_ensure_strict(node)` (aninhada) | 125 | Recursão sobre dict/list aplicando o `additionalProperties=False`. | nenhum | `_strict_response_format` |
| `get_llm_client(settings, *, temperature=0.8, max_tokens=4096, top_p=1.0, usage_sink=None) -> OpenAILLMClient` | 461 | Lê `llm_provider` (default openai) e `llm_model`. Azure: exige key, endpoint e deployment (= modelo), senão `ProviderNaoConfigurado`; cria `AsyncAzureOpenAI`. OpenAI: exige `openai_api_key`; cria `AsyncOpenAI`. Repassa `usage_sink` e `strict_usage=settings.llm_usage_strict`. | nenhum (só constrói cliente); log INFO | `dependencies.get_llm`, `scripts/migrations/reaccent_comportamentais.py` |

#### Classe `OpenAILLMClient`
Implementa `LLMClient` sobre um cliente async OpenAI/Azure; publica uso a cada resposta do provider.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(client, model, *, temperature=0.8, max_tokens=4096, top_p=1.0, provider="openai", usage_sink=None, strict_usage=False)` | 142 | Guarda cliente, modelo (atributo público mutável `model`), defaults, provider, sink e flag strict. | nenhum | `get_llm_client` |
| `is_reasoning() -> bool` | 177 | `is_reasoning_model(self.model)`. | nenhum | `application/entrevista_service.py` (2×) |
| `_descartar(motivo, *, correlation_id="", operation="", detalhe="")` | 181 | Chama `usage_sink.registrar_descarte(...)`; se o sink não tiver o método ou levantar, só loga `usage_event_lost ... contador_indisponivel`. | Log | `_publish_usage` |
| `_publish_usage(response, model) -> None` | 214 | Sem sink: retorna. Lê `get_llm_call_context()`; ausente → `RuntimeError` se strict, senão descarte `MOTIVO_CONTEXTO_AUSENTE`. Sem `response.usage` → descarte `MOTIVO_USAGE_AUSENTE`. Lê tokens de entrada/saída em ambos formatos (chat: `prompt/completion_tokens`; responses: `input/output_tokens`); faltando → `MOTIVO_CONTAGEM_AUSENTE`. Extrai `cached_tokens`, `cache_write_tokens`, `reasoning_tokens`, `total_tokens` (ou soma). `event_key = provider:response_id` (ou `provider:call:uuid4`). Monta `LLMUsage` e `await sink.publish(context, usage)`; exceção → descarte `MOTIVO_EXCECAO`. | HTTP (via sink) | `chat`, `_structured_via_responses`, `_structured_via_chat` |
| `chat(messages, *, temperature=None, max_tokens=None, json_mode=False, retries=3) -> str` | 312 | Até `retries` tentativas de `chat.completions.create` (timeout 120 s, `temperature` omitida em reasoning, `max_completion_tokens` só se > 0, `response_format json_object` se `json_mode`); publica uso; devolve o conteúdo com strip e `sem_nul`. Falha: warning + sleep 1 s; na última tentativa propaga. Defaults vêm das constantes (0.0 / 0), não dos atributos da instância. | HTTP LLM | `_structured_fallback_json`; `application/geracao/camada_psicografica.py`, `gerador_personas.py`, `questionario_service.py`, `sintese_service.py`, `entrevista_service.py` |
| `_structured_via_responses(messages, response_model, model) -> T` | 349 | `responses.parse(model, input, text_format, reasoning={"effort":"low"}, text={"verbosity":"low"}, timeout)`; publica uso; devolve `output_parsed` saneado ou parse manual de `output_text` (resposta truncada). | HTTP LLM | `_structured_uma_tentativa` |
| `_structured_via_chat(messages, response_model, temp, model) -> completion` | 368 | Monta `response_format` strict (ou passa a classe); usa `chat.completions.create` se houver formato strict, senão `beta.chat.completions.parse`; omite `temperature` em reasoning; publica uso; devolve o completion cru. | HTTP LLM | `_structured_uma_tentativa` |
| `_extrair_structured(completion, response_model) -> T` (staticmethod) | 392 | `refusal` → `RuntimeError`; devolve `message.parsed` saneado ou `model_validate(_parse_json_response(content))`. | nenhum | `_structured_uma_tentativa` |
| `_structured_fallback_json(messages, response_model, temp) -> T` | 401 | Anexa "Responda APENAS com JSON válido seguindo este schema: ..." à última mensagem `user` (ou adiciona uma nova), chama `self.chat(json_mode=True)` e valida. | HTTP LLM (via `chat`, com retries próprios) | `structured` |
| `_structured_uma_tentativa(messages, response_model, temp, model) -> T` | 422 | Roteia: gpt-5+ com `client.responses` → `_structured_via_responses`; senão `_structured_via_chat` + `_extrair_structured`. | HTTP LLM | `structured` |
| `structured(messages, response_model, *, temperature=None, retries=3) -> T` | 431 | Até `retries` tentativas (warning + sleep 1 s entre elas); na última falha recorre a `_structured_fallback_json`, cuja exceção é a que sobe. | HTTP LLM | `application/geracao/camada_psicografica.py`, `gerador_personas.py`, `questionario_service.py`, `sintese_service.py`; `scripts/migrations/reaccent_comportamentais.py` |

---

### `pkg/adapters/messaging/__init__.py`
> Reexporta `PesquisaSetupStore`, `RedisJobStore`, `close_redis_clients`, `get_redis_async_client`, `SQSOrchestrationQueue`, `build_orchestration_queue`.

### `pkg/adapters/messaging/redis_provider.py`
> Singleton do cliente `redis.asyncio.Redis` por processo (`lru_cache(maxsize=1)`), lido de `redis_host`/`redis_port` das settings.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `get_redis_async_client() -> Redis` | 17 | `Redis(host=s.redis_host, port=s.redis_port)` cacheado (pool reaproveitado). Sem senha/TLS/db configuráveis. | Conexão Redis (lazy) | `dependencies.py` (5 fábricas), `close_redis_clients` |
| `close_redis_clients() -> None` | 22 | Se o cache tem instância, `aclose()` e `cache_clear()`. Idempotente. | Fecha conexões Redis | `main.py:lifespan` (shutdown) |

### `pkg/adapters/messaging/redis_job_store.py`
> Adapter `JobStore`: lê as chaves Redis da orquestração assíncrona escritas pelas lambdas (`persona_job:{id}:meta` e `persona_job:{id}:persona:{i}`) e marca `persistido`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_key_meta(job_id) -> str` | 13 | `persona_job:{job_id}:meta`. | nenhum | `buscar_status`, `marcar_persistido` |
| `_key_persona(job_id, indice) -> str` | 17 | `persona_job:{job_id}:persona:{indice}`. | nenhum | `buscar_status` |
| `_decode(value)` | 21 | bytes → str UTF-8; demais intactos. | nenhum | `_decode_hash` |
| `_decode_hash(raw) -> dict` | 25 | Decodifica chaves e valores de um hash. | nenhum | `buscar_status` |

#### Classe `RedisJobStore`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(redis_client)` | 30 | Guarda o cliente. | nenhum | `dependencies.get_orquestracao_service`, `get_orquestracao_stream_service` |
| `buscar_status(job_id) -> Optional[dict]` | 33 | `None` se o meta não existe; senão `HGETALL` do meta e de cada persona (`0..total_personas-1`, com `indice`), devolvendo `{**meta, job_id, personas}`. | Redis (EXISTS, N+1 HGETALL) | `personas_concluidas`, `application/orquestracao_service.py`, `application/orquestracao_stream_service.py` |
| `personas_concluidas(job_id) -> list[dict]` | 46 | Filtra personas com `status == "concluido"` e `dados_completos` presente, devolvendo o JSON desserializado. | Redis | `application/orquestracao_service.py` |
| `marcar_persistido(job_id) -> None` | 59 | `HSET meta status=persistido`. | Redis | `application/orquestracao_service.py` |

### `pkg/adapters/messaging/pesquisa_setup_store.py`
> Store Redis do vínculo `pesquisa_setup:{pesquisa_id} -> tenant_id` (prova de que o id foi cunhado pelo servidor para aquele tenant). Ciclo: registrar → adotar (CAS Lua para `adotado:{tenant}`) → encerrar (DEL no fim da síntese) ou descartar (DEL só se não adotado); TTL de 7 dias como rede de segurança. Todas as operações são fail-safe (log + `False`/no-op).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `chave(pesquisa_id) -> str` | 55 | `pesquisa_setup:{pesquisa_id}`. | nenhum | métodos de `PesquisaSetupStore` |

#### Classe `PesquisaSetupStore`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(redis_client, *, ttl_seconds)` | 62 | Guarda cliente e TTL. | nenhum | `dependencies.get_pesquisa_setup_store` |
| `registrar(pesquisa_id, tenant_id) -> bool` | 66 | `SET chave tenant_id EX ttl`; falha → warning `pesquisa_setup_registro_falhou` e `False`. | Redis | `routes/pesquisas.py:55` |
| `adotar(pesquisa_id, tenant_id) -> bool` | 77 | `EVAL _LUA_ADOTAR`: se valor == tenant, troca por `adotado:{tenant}` renovando TTL e devolve 1. `False` se chave ausente, de outro tenant, já adotada ou erro de Redis (rota cai em `uuid4()`). | Redis (Lua atômico) | `routes/entrevistas.py:67` |
| `encerrar(pesquisa_id) -> None` | 102 | `DEL` incondicional; erro só loga. | Redis | `routes/entrevistas.py:114` (finally do stream) |
| `descartar(pesquisa_id, tenant_id) -> bool` | 113 | `EVAL _LUA_DESCARTAR`: apaga só se valor == tenant cru (não adotado). | Redis (Lua atômico) | `routes/pesquisas.py:74` |

### `pkg/adapters/messaging/sqs_queue.py`
> Adapter `OrchestrationQueue` sobre SQS (boto3 síncrono em executor). Fail-loud: URL ausente ou fila inexistente → `FilaNaoConfigurada` (503); outra falha → `FalhaAoPublicar` (502).

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_e_fila_inexistente(exc) -> bool` | 48 | True se `exc.response["Error"]["Code"]` ∈ {`QueueDoesNotExist`, `AWS.SimpleQueueService.NonExistentQueue`}. | nenhum | `SQSOrchestrationQueue.enviar` |
| `get_sqs_client()` | 94 | `boto3.client("sqs", region_name=aws_region, endpoint_url=aws_endpoint_url?)`. | nenhum (cria client) | `build_orchestration_queue` |
| `build_orchestration_queue() -> SQSOrchestrationQueue` | 102 | Combina client e `sqs_orchestration_queue_url`. | nenhum | `dependencies.get_orquestracao_service` |

#### Classe `SQSOrchestrationQueue`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(client, queue_url)` | 57 | Guarda client e URL. | nenhum | `build_orchestration_queue` |
| `enviar(payload) -> None` | 61 | URL vazia → log + `FilaNaoConfigurada`. Senão `send_message(QueueUrl, MessageBody=json.dumps(payload))` em `run_in_executor`. Fila inexistente → log com a URL + `FilaNaoConfigurada("fila de orquestração indisponível")`; outra exceção → `FalhaAoPublicar(str(exc))`. | SQS | `application/orquestracao_service.py:58` |

---

### `pkg/adapters/pdf/__init__.py`
> Apenas docstring ("Adapter de exportação PDF (FPDF; CPU-bound rodado em executor)").

### `pkg/adapters/pdf/pdf_export.py`
> Gera o relatório da pesquisa em PDF com FPDF (Helvetica, latin-1): cabeçalho, síntese por bloco, síntese por pergunta e respostas individuais por persona. Geração síncrona, exposta em executor por `gerar_pdf_async`. Constantes `_W=170`, `_LIMITE_TRUNCAMENTO=2000`, `_BLOCO_GENERICO="Geral"`.

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `clean_text(val) -> str` | 15 | Vazio → `""`; troca aspas/travessões/reticências/bullet tipográficos por ASCII e força latin-1 com `replace`. | nenhum | `_multi_cell`, `_cabecalho`, `_secao_*` |
| `_info_demografica(persona_dados_json) -> str` | 39 | Parseia o JSON da persona (formato `demografia` ou v3 `identidade_completa.identity_core.demographics`) e monta "gênero \| N anos \| ocupação \| cidade \| Classe X"; qualquer erro → `""`. | nenhum | `_agrupar_por_persona` |
| `_agrupar_por_persona(respostas_rows) -> dict` | 69 | Agrupa por `persona_id` preservando ordem: `{nome, info, respostas:[{bloco,pergunta,resposta}]}`. | nenhum | `gerar_pdf_entrevista` |
| `_multi_cell(pdf, text, font_style="", font_size=10)` | 89 | `multi_cell` com fonte; se o FPDF recusar, tenta com o texto truncado em 2000 chars. | nenhum | `_secao_*`, `_resposta_da_persona` |
| `_titulo_secao(pdf, texto)` | 99 | Título negrito 14 pt + espaçamento. | nenhum | `_secao_sintese_por_bloco`, `_secao_sintese_por_pergunta`, `_secao_respostas_individuais` |
| `_data_formatada(criado_em) -> str` | 106 | ISO → `dd/mm/aaaa hh:mm`; senão devolve o valor cru. | nenhum | `_cabecalho` |
| `_cabecalho(pdf, row, total_respostas)` | 114 | Nova página, nome da pesquisa (18 pt) e linha "Data \| Personas \| Respostas" em cinza. | nenhum | `gerar_pdf_entrevista` |
| `_secao_sintese_por_bloco(pdf, sinteses_rows)` | 132 | Seção "Sintese por Bloco": título do bloco + síntese. | nenhum | `gerar_pdf_entrevista` |
| `_secao_sintese_por_pergunta(pdf, sinteses_perguntas_rows)` | 143 | Nova página; agrupa visualmente por bloco (faixa colorida) e escreve pergunta em itálico + síntese. | nenhum | `gerar_pdf_entrevista` |
| `_resposta_da_persona(pdf, resp)` | 165 | "P: [bloco] pergunta" (prefixo omitido se bloco "Geral") e "R: resposta"; exceção é engolida, espaçamento mantido. | nenhum | `_secao_respostas_individuais` |
| `_secao_respostas_individuais(pdf, personas)` | 179 | Para cada persona: faixa com nome, linha demográfica (se houver) e as respostas. | nenhum | `gerar_pdf_entrevista` |
| `gerar_pdf_entrevista(row, respostas_rows, sinteses_rows, sinteses_perguntas_rows=None) -> bytes` | 198 | Orquestra: agrupa, cria FPDF (auto page break 20), cabeçalho, seções opcionais de síntese, respostas; devolve `bytes(pdf.output())`. | CPU | `gerar_pdf_async` |
| `nome_arquivo_pdf(nome_entrevista) -> str` | 220 | Remove caracteres não `\w\s-`, troca espaços por `_`: `relatorio_<nome>.pdf` (default "pesquisa"). | nenhum | `routes/entrevistas.py:275` |
| `gerar_pdf_async(row, respostas_rows, sinteses_rows, sinteses_perguntas_rows=None) -> bytes` | 225 | Executa `gerar_pdf_entrevista` no executor default. | CPU em thread | `routes/entrevistas.py:274` |

---

### `pkg/adapters/usage/__init__.py`
> Reexporta `ApiAppUsageClient`, `close_usage_client`, `get_usage_client`.

### `pkg/adapters/usage/api_app_usage_client.py`
> Publicação fail-open dos eventos de consumo LLM em `POST {API_APP_URL}/internal/llm-usage` (ledger `llm_usage_events` do api-app). Três defesas: retry com backoff (3 tentativas, 0,25 s e 0,75 s), circuit breaker (abre após 5 falhas consecutivas por 30 s) e `httpx.AsyncClient` compartilhado. Todo descarte passa por `_perder` (log + contador), exposto em `GET /personas/interno/llm-usage/stats`. `publish` nunca levanta.

#### Classe `ApiAppUsageClient`

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `__init__(base_url, *, timeout=2.0, sleep=None, monotonic=None)` | 64 | Monta `_url = base/internal/llm-usage`, injeta sleep/relógio (testes), zera breaker e contadores (`_publicados`, `_deduplicados`, `_perdidos`). | nenhum | `get_usage_client` |
| `_get_client() -> httpx.AsyncClient` | 95 | Cria o cliente (timeout por tentativa) na primeira publicação ou se fechado. | nenhum | `publish` |
| `aclose() -> None` | 101 | Fecha o cliente HTTP se aberto e zera a referência. | Fecha conexão | `close_usage_client` |
| `_perder(motivo, *, event_key="", correlation_id="", operation="", detalhe="")` | 109 | Incrementa `_perdidos[motivo]` e loga `usage_event_lost ...` em ERROR. Ponto único de descarte. | Log | `registrar_descarte`, `publish` |
| `registrar_descarte(motivo, *, correlation_id="", operation="", detalhe="")` | 141 | Contabiliza perda ocorrida antes do sink (no adapter LLM) via `_perder`. | Log | `OpenAILLMClient._descartar` |
| `estatisticas() -> dict` | 162 | Snapshot: destino, circuito aberto, falhas consecutivas, publicados, deduplicados, perdidos por motivo e total. | nenhum | `routes/interno.py:51` |
| `_circuito_aberto() -> bool` | 176 | `monotonic() < _aberto_ate`. | nenhum | `publish`, `estatisticas` |
| `_registrar_sucesso()` | 180 | Zera falhas e fecha o circuito. | nenhum | `publish` |
| `_registrar_falha(event_key)` | 185 | Incrementa falhas; ao chegar a 5 abre o circuito por 30 s e loga `usage_circuit_open`. | Log | `publish` |
| `publish(context, usage) -> None` | 199 | Circuito aberto → perda `MOTIVO_CIRCUITO_ABERTO`. Monta payload (event_key, provider_response_id, tenant_id, user_id, correlation_id, operation, provider, model, tokens, occurred_at ISO). Loop de 3 tentativas: `httpx.HTTPError` → backoff ou perda `ERRO_DE_REDE` + falha no breaker; outra exceção → perda `EXCECAO` + falha; 200/201 → sucesso + `_contabilizar_aceite`; outros < 500 → perda `REJEITADO_4XX` sem mexer no breaker (com corpo curto no log); 5xx → backoff ou perda `ERRO_5XX` + falha. | HTTP api-app | `OpenAILLMClient._publish_usage` |
| `_contabilizar_aceite(response)` | 294 | Lê `{"created": bool}` do corpo (ilegível → criado); incrementa `_publicados` ou `_deduplicados`. | nenhum | `publish` |
| `_esperar_ou_desistir(tentativa) -> bool` | 312 | Se ainda há tentativa, dorme `BACKOFF_SEGUNDOS[tentativa]` e devolve True; senão False. | sleep | `publish` |

#### Funções do módulo

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_corpo_curto(response, limite=200) -> str` | 327 | Primeiros 200 chars do corpo sem quebras; erro → `"<corpo ilegivel>"`. | nenhum | `ApiAppUsageClient.publish` |
| `get_usage_client(base_url) -> ApiAppUsageClient` | 348 | Singleton global do processo (necessário para o breaker funcionar); recria se a URL mudar. | nenhum | `dependencies.get_llm`, `routes/interno.py:51` |
| `close_usage_client() -> None` | 364 | Fecha e zera o singleton. Idempotente. | Fecha conexão | `main.py:lifespan` |

---

### `scripts/export_setup_correlation_pairs.py`
> Passo operacional obrigatório antes da migration `p6i7d8e9f0a1`: exporta para JSON os pares `(id, setup_correlation_id)` de `personas.entrevistas` (única cópia do vínculo após o drop da coluna). Usa `psycopg2` com `DATABASE_URL` do ambiente.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `main() -> int` | 42 | Arg `--saida` (default `setup_correlation_pairs.json`); sem `DATABASE_URL` → stderr e código 2. Executa `CONSULTA` (`WHERE setup_correlation_id IS NOT NULL ORDER BY criado_em`), grava JSON indentado e imprime a contagem (aviso se zero). | DB (leitura), escrita de arquivo | execução manual (`__main__`) |

### `scripts/migrations/reaccent_comportamentais.py`
> Migração one-off: re-acentua `nome`/`valor` de `dados.atributos_comportamentais[]` das personas usando o LLM em lotes de 40 strings distintas, com guarda anti-alucinação `mesmo_texto` (aceita só se, sem acento/caixa/`_`, o texto for idêntico). `--dry-run` por padrão; `--apply` grava. Reusa `get_llm_client`, `build_engine`, `models.Persona`, `mappers._dumps`, `domain.persona_dados`.

Modelos Pydantic locais: `_ItemReacent` (`original: str`, `acentuado: str`) e `_LoteReacent` (`itens: List[_ItemReacent]`).

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `_coletar_distintos(dados) -> set[str]` | 65 | Coleta strings não vazias de `nome`/`valor` dos atributos comportamentais. | nenhum | `_run` |
| `_reacentuar_lote(llm, textos) -> dict[str, str]` | 78 | `llm.structured(..., _LoteReacent, temperature=0.0)`; mantém só pares em que `original` estava no lote, passa em `mesmo_texto` e de fato mudou; descarta os demais com aviso. Falha do lote → `{}`. | HTTP LLM | `_run` |
| `_run(apply) -> int` | 111 | Cria engine/sessionmaker e LLM sem usage sink; carrega todas as personas, coleta distintos, re-acentua em lotes, aplica `remapear_comportamentais` por persona e, com `apply`, reescreve `row.dados` e faz commit. Imprime o mapa e a contagem. | DB (leitura de todas as personas, escrita opcional), LLM | `main` |
| `main() -> int` | 169 | Parse de `--apply` e `asyncio.run(_run(...))`. | — | execução manual |

Nota: o LLM é criado sem `usage_sink`, então as chamadas desse script não são medidas no ledger (não determinável se é intencional).

### `scripts/smoke_persona_token_usage.py`
> Smoke manual: gera uma persona real via `POST /personas/gerar-direto/ticket` + `GET /personas/gerar-direto/stream` em `127.0.0.1:5802` com headers de gateway fixos (`mjv-admin`), e confere no Postgres local `aira_app_test` que as 6 operações esperadas (`persona_profiles`, `persona_narrative`, `persona_personality_axioms`, `persona_knowledge_ignorance`, `persona_anchors_media`, `persona_summary`) aparecem em `llm_usage_events` sob o `jti` do ticket.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `ticket_jti(ticket) -> str` | 38 | Decodifica (sem verificar) o payload base64url do JWT e devolve `jti`. | nenhum | `main` |
| `load_usage(correlation_id) -> list[dict]` | 45 | SELECT de tokens por operação em `llm_usage_events` ordenado por `occurred_at`. | DB | `main` |
| `validate(events, rows) -> dict` | 68 | Exige último evento `tipo=concluido` com `quantidade=1`, nenhuma `sub_etapa=erro` e todas as operações esperadas; agrega chamadas/tokens por operação e totais. | nenhum | `main` |
| `main() -> None` | 119 | Pede o ticket, consome o SSE até `concluido`/`erro`, consulta o ledger, valida e imprime JSON. | HTTP, DB | execução manual |

Obs.: a docstring do segundo smoke fala em "sete etapas" de persona, mas este conjunto tem seis operações.

### `scripts/smoke_quali_token_usage.py`
> Smoke manual da pesquisa qualitativa: cria setup (`POST /personas/pesquisas/setup`), gera roteiro com o `pesquisa_id`, roda `POST /personas/entrevistas/v2/gerar` (SSE) e confere que as 5 operações (`quali_questionnaire`, `quali_interview_persona`, `quali_synthesis_block`, `quali_synthesis_question`, `quali_synthesis_overall`) caem num único `correlation_id` = `entrevista_id` = `pesquisa_id`, que a entrevista foi persistida e que a chave `pesquisa_setup:{id}` foi apagada no fim.

| Método | Linha | O que faz | Efeitos colaterais / I/O | Chamado por |
|---|---|---|---|---|
| `load_usage(database_url, correlation_id) -> list[dict]` | 66 | SELECT de operation/tokens em `llm_usage_events`. | DB (ledger) | `main` |
| `entrevista_existe(entrevista_id) -> bool` | 82 | Confere a PK em `personas.entrevistas` (banco `aira_personas`). | DB | `main` |
| `chave_de_setup_viva(pesquisa_id) -> bool \| None` | 92 | `EXISTS pesquisa_setup:{id}` via redis síncrono; Redis inalcançável → `None`. Esperado `False`. | Redis | `main` |
| `agregar(rows) -> dict` | 108 | Soma chamadas e tokens por operação e totais. | nenhum | `main` |
| `validar(pesquisa_id, entrevista_id, rows) -> None` | 126 | Falha se não houve evento `iniciada`, se o id não foi adotado, se não há eventos ou se falta operação. | nenhum | `main` |
| `main() -> None` | 146 | Lista personas (até 2), setup, roteiro, stream até `resultado`/`error`, consulta ledger, valida e imprime relatório JSON. | HTTP, DB, Redis | execução manual |

---

### Diagramas

#### Boot da aplicação (app factory, lifespan, config e DI)

```mermaid
sequenceDiagram
    participant Uv as Uvicorn
    participant Main as main.py
    participant App as FastAPI
    participant Cfg as config.get_settings
    participant Src as AwsSecretSource
    participant SM as AWS Secrets Manager
    participant DI as dependencies.py
    participant Rt as Rota

    Uv->>Main: import personas_sinteticas_quali.main
    Main->>Main: logging.basicConfig INFO
    Main->>App: create_app()
    App->>App: GZipMiddleware e register_error_handlers
    App->>App: include_router health, grupos, entrevistas, ..., personas por ultimo
    Uv->>App: startup (lifespan)
    App->>Cfg: get_settings() com lru_cache
    Cfg->>Src: fontes init, secret, env, dotenv
    alt AWS_SECRET_ARN definido
        Src->>SM: get_secret_value
        SM-->>Src: JSON do secret
        Src-->>Cfg: chaves nao-bootstrap em minusculas
    else sem ARN
        Src-->>Cfg: vazio, usa env e .env
    end
    Cfg->>Cfg: validators DATABASE_URL, API_APP_URL, REDIS_URL, fallback SSE secret
    alt validacao falha
        Cfg-->>App: excecao, lifespan so loga warning
    else ok
        Cfg-->>App: Settings, loga fonte, banco e LLM
    end
    Note over Uv,App: servindo requests
    Rt->>DI: Depends(get_llm / get_uow / get_*_service)
    DI->>Cfg: get_settings()
    DI-->>Rt: service montado com UoW, Redis, SQS, LLM e usage sink
    Uv->>App: shutdown (lifespan)
    App->>App: dispose da engine se criada
    App->>App: close_redis_clients e close_usage_client
```

#### Autenticação de uma request (gateway trust; sem JWT/JWKS neste serviço)

```mermaid
sequenceDiagram
    participant C as Cliente
    participant GW as api-gateway
    participant R as Rota FastAPI
    participant A as auth.py
    participant UD as UserDirectory (Postgres)

    C->>GW: request com Bearer JWT
    GW->>GW: valida JWT RS256 e iss (fora deste servico)
    GW->>R: headers x-user-sub, x-app-roles, x-tenant-id, x-customer-id, x-user-email
    R->>A: Depends get_current_user_id
    alt x-user-sub ausente
        A-->>C: 401 Nao autenticado
    end
    R->>A: Depends get_resolved_tenant_id
    A->>A: parse x-app-roles
    alt role mjv-admin ou mjv-member
        alt x-customer-id presente
            alt mjv-admin
                A-->>R: tenant = x-customer-id
            else mjv-member
                A->>UD: mjv_atribuido(sub, customer)
                alt nao atribuido
                    A-->>C: 403
                else atribuido
                    A-->>R: tenant = x-customer-id
                end
            end
        else sem customer
            A->>UD: customer_default_mjv(sub)
            alt banco indisponivel
                A-->>C: 503 Servico temporariamente indisponivel
            else default encontrado
                A-->>R: tenant = customer default
            else nenhum
                A->>A: cai para x-tenant-id
            end
        end
    end
    alt x-tenant-id ausente
        A-->>C: 401 Tenant nao determinado
    else presente
        A-->>R: tenant = x-tenant-id
    end
    Note over R,A: rotas /personas/interno usam verify_internal_token com x-internal-token
```

#### Chamada LLM com registro de uso (openai_client para api_app_usage_client)

```mermaid
sequenceDiagram
    participant Svc as Service de aplicacao
    participant Ctx as llm_usage_context
    participant L as OpenAILLMClient
    participant P as OpenAI ou Azure
    participant U as ApiAppUsageClient
    participant API as api-app internal llm-usage

    Svc->>Ctx: generation_usage_scope e llm_operation_scope
    Svc->>L: structured(messages, Model)
    loop ate 3 tentativas
        alt modelo gpt-5+ com Responses API
            L->>P: responses.parse
        else outros modelos
            L->>P: chat.completions.create json_schema strict ou beta parse
        end
        P-->>L: resposta com usage
        L->>Ctx: get_llm_call_context()
        alt sem contexto
            L->>U: registrar_descarte contexto ausente
        else sem usage ou contagem
            L->>U: registrar_descarte
        else ok
            L->>U: publish(context, LLMUsage)
            alt circuito aberto
                U->>U: _perder circuito aberto
            else circuito fechado
                loop ate 3 tentativas com backoff 0.25s e 0.75s
                    U->>API: POST payload com event_key
                    alt 200 ou 201
                        API-->>U: created true ou false
                        U->>U: sucesso, conta publicado ou deduplicado
                    else 4xx
                        U->>U: _perder rejeitado sem tocar breaker
                    else 5xx ou erro de rede
                        U->>U: retry, depois _perder e registrar_falha
                    end
                end
            end
        end
        L->>L: _sanear_modelo remove NUL
    end
    alt todas as tentativas falharam
        L->>L: _structured_fallback_json via chat json_mode
    end
    L-->>Svc: modelo Pydantic validado
```
