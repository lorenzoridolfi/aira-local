# api-ai-squad — atalhos de desenvolvimento. Requer uv (https://docs.astral.sh/uv/).
UV ?= uv
# Os alvos que sobem a aplicação leem o .env local, se existir (a aplicação não o lê sozinha).
RUN := $(UV) run $(if $(wildcard .env),--env-file .env,)

.PHONY: install lint typecheck test test-unit test-integration coverage migrate run worker seed seed-readouts up down

install:
	$(UV) sync

lint:
	$(UV) run ruff check .
	$(UV) run ruff format --check .
	$(UV) run lint-imports

typecheck:
	$(UV) run mypy --strict app tests/fakes scripts

test-unit:
	$(UV) run pytest tests/unit -q

test-integration:
	$(UV) run pytest tests/integration tests/e2e -q

test: test-unit test-integration

coverage:
	$(UV) run pytest tests/unit -q \
		--cov=app/modules/orchestration/domain --cov=app/modules/orchestration/application \
		--cov=app/modules/dossiers/domain --cov=app/modules/dossiers/application \
		--cov=app/modules/admin/domain --cov=app/modules/admin/application \
		--cov-report=term-missing --cov-fail-under=85

migrate:
	$(RUN) alembic upgrade head

run:
	$(RUN) python -m app.main

worker:
	$(RUN) python -m app.worker

seed:
	$(RUN) python -m scripts.seed_catalog

seed-readouts:
	$(RUN) python -m scripts.seed_readouts

up:
	docker compose up -d --build

down:
	docker compose down -v
