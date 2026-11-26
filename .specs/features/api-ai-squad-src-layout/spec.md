# Feature: api-ai-squad — mover código para `src/`

## Objetivo

Reorganizar o app `apps/api-ai-squad` do layout flat (código na raiz) para um
**src layout**: todo o código Python da API dentro de `src/`, mantendo dados,
migrations, testes, scripts e infra na raiz.

## Decisões (confirmadas com o usuário)

- **CTX-1 — Escopo do `src/`:** apenas código Python. Ficam **na raiz**:
  `crew_data/`, `data/`, `static/`, `alembic/` + `alembic.ini`, `tests/` +
  `conftest.py`, `scripts/`, `Dockerfile`, `entrypoint.sh`, `requirements.txt`,
  `pytest.ini`, `package.json`, `.dockerignore`, `.env*`, `README.md`.
- **CTX-2 — Estratégia de import:** manter imports flat (`import config`,
  `from engine import loader`). `src/` passa a ser a raiz de import via
  `--app-dir src` / `prepend_sys_path=src` / `pythonpath=src`. **Zero reescrita
  de import** no código e nos testes.

## Escopo — o que move para `src/`

Módulos: `config.py`, `db.py`, `events.py`, `main.py`, `models.py`, `store.py`.
Pacotes: `adapters/`, `engine/`, `llm/`, `routes/`.

## Requisitos

- **RF-1** Todo o código Python listado acima vive sob `src/`; a raiz não contém
  mais `.py` de aplicação (exceto `conftest.py`, que fica com os testes).
- **RF-2** Imports internos permanecem inalterados (flat). `src/` é adicionado ao
  `sys.path` em runtime, testes e Alembic.
- **RF-3** A resolução de arquivos ancorada em `__file__` continua apontando para
  os assets na **raiz** do app:
  - `config.py`: `.env`, `crew_data/`, `data/squads/`.
  - `main.py`: `static/index.html`.
- **RF-4** Os alvos de execução sobem o serviço a partir de `src/`:
  `uvicorn main:app --app-dir src` no `entrypoint.sh`, `scripts/dev.mjs`,
  `scripts/start.mjs`.
- **RF-5** A suíte de testes (`scripts/test.mjs` → `pytest tests -q`) roda sem
  variável de ambiente extra: `pytest.ini` declara `pythonpath = src`.
- **RF-6** O Alembic (`alembic upgrade head`) importa `config`/`models` de `src/`
  via `prepend_sys_path = src` no `alembic.ini`.
- **RF-7** A imagem Docker continua funcional: `COPY . /app/` traz `src/`;
  `entrypoint.sh` usa `--app-dir src`.

## Critérios de aceite

- **CA-1** `PYTHONPATH=src .venv/bin/python -c "import main"` importa sem erro
  (prova imports + âncora de `static`).
- **CA-2** `PYTHONPATH=src .venv/bin/python -c "import config; print(config.CREW_SKILL_DIR, config.SQUADS_DIR)"`
  imprime caminhos que **existem** e apontam para `<app_root>/crew_data` e
  `<app_root>/data/squads` (não para dentro de `src/`).
- **CA-3** `.venv/bin/python -m pytest tests -q` tem o **mesmo resultado** de antes
  do refactor (mesma contagem de pass/skip; nenhuma regressão de import).
- **CA-4** `git ls-files apps/api-ai-squad/*.py` não lista mais módulos de app na
  raiz; eles aparecem sob `src/`. Histórico preservado (`git mv`).

## Fora de escopo

- Transformar `src/` em pacote instalável (`src/app/…`) ou reescrever imports.
- Mover `crew_data/`, `data/`, `static/`, `alembic/`, `tests/`.
- Qualquer mudança de comportamento de runtime, rotas, DB ou LLM.

## Riscos

- **R-1 (path re-anchoring):** trocar a âncora errada em `config.py`/`main.py`
  quebra a leitura de `crew_data`/`data`/`static` só em runtime (não no import).
  Mitigado por CA-1/CA-2.
- **R-2 (pytest rootdir):** `conftest.py` na raiz já força o rootdir; sem
  `pythonpath=src` os testes perdem `import config`. Mitigado por RF-5/CA-3.
- **R-3 (Alembic):** `env.py` faz `from config import …` / `from models import …`;
  depende de `prepend_sys_path=src`. Mitigado por RF-6.
