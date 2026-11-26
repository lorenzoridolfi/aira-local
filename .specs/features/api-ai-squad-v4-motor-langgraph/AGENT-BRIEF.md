# Brief comum para sub-agentes (motor LangGraph do v4)

- App: `/Users/user/Projetos/Aira/Plataform/apps/api-ai-squad-v4`. Python 3.13, uv em `~/.local/bin/uv` (use `~/.local/bin/uv run ...`).
- Leia ANTES: `.specs/features/api-ai-squad-v4-motor-langgraph/{spec.md,context.md,design.md}` e sua task em `tasks.md`.
  Referência do legado (prompts verbatim com arquivo:linha): `legado-execucao-e-prompts.md`. Código do legado: `apps/api-ai-squad/src/v2/engine/`.
- Arquitetura hexagonal: `app/modules/<m>/{domain,application/{ports/inbound,ports/outbound,use_cases,engine},infrastructure,interfaces/http}`.
  Portas = `typing.Protocol`; domínio `@dataclass(frozen=True, slots=True)`; use cases com deps keyword-only. Adaptadores prefixados pela tecnologia. Fakes em `tests/fakes/`.
  Código/docstrings/erros em inglês; prompts e mensagens ao usuário em PT-BR. Marque desvios com comentário `SPEC_DEVIATION` e IDs de decisão (D-x, LG-xx).
- import-linter (pyproject `[tool.importlinter]`): domain/application NÃO importam fastapi, sqlalchemy, redis, openai, pydantic, httpx, structlog, etc.; módulos independentes entre si.
- Gate — rode SÓ o que você alterou (sem suíte inteira, sem reinstalar à toa):
  `~/.local/bin/uv run ruff check <arquivos>` · `~/.local/bin/uv run ruff format --check <arquivos>` · `~/.local/bin/uv run mypy --strict <arquivos/pacotes tocados>` · `~/.local/bin/uv run lint-imports` · `~/.local/bin/uv run pytest <seus testes> -q`.
  Testes de integração usam testcontainers; se travar no credsStore do Docker, use `DOCKER_CONFIG` sem credenciais (o conftest já faz).
- Banco SEMPRE via env `DATABASE_URL`; nunca aplique migration em RDS/remoto.
- NÃO faça git commit (o orquestrador commita). NÃO edite arquivos fora do escopo da sua task — outros agentes trabalham em paralelo no mesmo repo (pyproject/uv.lock só a task T2).
- Fonte de dados: SÓ a estrutura que o admin do v4 grava (ai_crew + orch_*_settings). Nada de crew_data.
- Relatório final em português: Status (Complete|Blocked|Partial), arquivos alterados, resultado do gate (contagens), SPEC_DEVIATIONs, problemas.
