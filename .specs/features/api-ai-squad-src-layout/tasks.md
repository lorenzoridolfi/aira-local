# Tasks: api-ai-squad — src layout

Todas as tarefas rodam em `apps/api-ai-squad/`. Commit único ao final (refactor
atômico), a menos que a verificação peça split.

## T1 — Criar `src/` e mover os módulos (git mv)

- **What:** mover para `src/` preservando histórico.
- **Where:** `git mv config.py db.py events.py main.py models.py store.py src/`
  e `git mv adapters engine llm routes src/`.
- **Reuses:** —
- **Done when:** `git status` mostra os renames; nada de app `.py` na raiz exceto
  `conftest.py`.
- **Depends on:** —
- **Tests:** —
- **Gate:** `git ls-files 'src/*.py' 'src/**/*.py'` lista os módulos movidos.

## T2 — Re-ancorar paths em `config.py` e `main.py`

- **What:** introduzir `_app_root = os.path.dirname(_script_dir)` em `src/config.py`
  e usar `_app_root` (em vez de `_script_dir`) para: `load_dotenv(.env)`,
  `_default_skill = _app_root/crew_data`, base do join de `CREW_SKILL_DIR`,
  `SQUADS_DIR = _app_root/data/squads`, e `Settings.model_config.env_file`.
  Em `src/main.py`, ancorar `_INDEX` no diretório-pai:
  `dirname(dirname(abspath(__file__)))/static/index.html`.
- **Where:** `src/config.py` (linhas ~28–31, 144–153, 172), `src/main.py` (`_INDEX`).
- **Reuses:** `_script_dir` já existente.
- **Done when:** as 5 âncoras de dado/config em config.py apontam para `_app_root`;
  `_INDEX` aponta para a raiz.
- **Depends on:** T1
- **Tests:** CA-2 (smoke de caminhos).
- **Gate:** `PYTHONPATH=src .venv/bin/python -c "import config; import os; \
  assert os.path.isdir(config.SQUADS_DIR) and os.path.isdir(config.CREW_SKILL_DIR)"`.

## T3 — Atualizar alvos de execução (uvicorn)

- **What:** acrescentar `--app-dir src` (ou `--app-dir /app/src`) ao alvo
  `main:app`.
- **Where:** `entrypoint.sh`, `scripts/dev.mjs`, `scripts/start.mjs`. Atualizar os
  comentários "layout achatado / main.py na raiz" nesses arquivos.
- **Reuses:** invocação uvicorn existente.
- **Done when:** os 3 alvos usam `--app-dir src`.
- **Depends on:** T1
- **Tests:** CA-1.
- **Gate:** `grep -R "app-dir src" entrypoint.sh scripts/dev.mjs scripts/start.mjs`
  retorna as 3 ocorrências.

## T4 — Config de testes e migrations

- **What:** `pytest.ini`: adicionar `pythonpath = src`. `alembic.ini`: trocar
  `prepend_sys_path = .` por `prepend_sys_path = src`. Atualizar o docstring do
  `conftest.py` (a menção a "rootdir no sys.path" agora é via `pythonpath=src`).
- **Where:** `pytest.ini`, `alembic.ini`, `conftest.py`.
- **Reuses:** —
- **Done when:** ini's atualizados; docstring coerente.
- **Depends on:** T1
- **Tests:** CA-3.
- **Gate:** `.venv/bin/python -m pytest tests -q` sem `ModuleNotFoundError`.

## T5 — Docker / dockerignore (comentários + sanidade)

- **What:** confirmar que `COPY . /app/` traz `src/` (traz — nenhuma mudança
  funcional necessária). Atualizar os comentários do `Dockerfile` que descrevem o
  "layout achatado (main.py na raiz)" para refletir `src/` + `--app-dir`.
  Conferir que `.dockerignore` não exclui `src/` (não exclui).
- **Where:** `Dockerfile` (comentários), `.dockerignore` (só leitura/confirmação).
- **Reuses:** —
- **Done when:** comentários coerentes; nenhuma regra do `.dockerignore` bate em
  `src/`.
- **Depends on:** T2, T3
- **Tests:** —
- **Gate:** revisão do diff do `Dockerfile`.

## T6 — Verificação final (gate da feature)

- **What:** rodar os critérios de aceite.
- **Where:** `apps/api-ai-squad/`.
- **Done when:** CA-1, CA-2, CA-3, CA-4 verdes.
- **Depends on:** T2, T3, T4, T5
- **Tests:**
  - `PYTHONPATH=src .venv/bin/python -c "import main"` (CA-1)
  - smoke de caminhos (CA-2)
  - `.venv/bin/python -m pytest tests -q` == baseline (CA-3)
  - `git ls-files '*.py'` sem app-modules na raiz (CA-4)
- **Gate:** todos acima verdes; caso a suíte tenha baseline com falhas
  pré-existentes, comparar contagem antes/depois (não introduzir regressão).

## Ordem

T1 → T2 ‖ T3 ‖ T4 → T5 → T6 (T2/T3/T4 independentes após T1).
