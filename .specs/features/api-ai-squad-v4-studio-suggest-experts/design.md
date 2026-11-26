# Design — suggest-experts no v4

```
interfaces  compat/studio_squads_router.py  POST /{slug}/suggest-experts → CastSuggestionOut
application use_cases/cast.py  SuggestCastUseCase(uow_factory, advisor)
            ports/integrations.py  CastAdvisor (Protocol) + CastAdvisorError
            ports/library.py  LibraryReader.cast_candidates(scope)
domain      cast.py  CastBrief, Seat, CastCandidate, SYSTEM_PROMPT, user_prompt,
            CHOICES_SCHEMA, parse_choices, validate_choices → (CastSuggestion, CastGap)
infra       persistence/reader.py  cast_candidates (SQL; visible_from + current version)
bootstrap   admin_bridge.py  CastAdvisorBridge(LlmGateway, LlmRateLimiter) — role AUTHORING
orchestration  LlmCallRole.AUTHORING (deployment/effort do orquestrador no Azure;
            fake determinístico: 1º agente livre por papel, parseando o prompt)
shared      errors.UpstreamError → 502 (problems.py)
```

- O admin não importa orquestração (import-linter: independence): a porta `CastAdvisor`
  recebe `(system, user, schema)` e devolve `JsonObject`; a ponte no bootstrap traduz para
  `LlmRequest` e converte `LlmError` em `CastAdvisorError`.
- O caso de uso: lê ficha (GetEntity semantics: `uow.reader.sheet`) + candidatos na MESMA
  unidade de trabalho; fecha a UoW antes da LLM (não segura conexão durante a chamada).
- Domínio puro (sem pydantic): `parse_choices` tolera o JSON (campos ausentes/tipos errados
  viram default).
