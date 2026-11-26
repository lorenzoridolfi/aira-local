# Spec — Scaffold das lambdas de Interview

## Contexto

A plataforma Aira já possui o microsserviço `apps/microservices/aira-orchestration`:
uma Lambda **Python 3.13 (arm64)** disparada por **SQS**, com DLQ, falha parcial de
lote (`ReportBatchItemFailures`), template SAM autocontido e testes pytest.

Esta feature replica esse padrão para o domínio **interview**, criando duas novas
lambdas sob uma pasta agrupadora `interview/`.

Decisão de wiring (definida com o usuário em 2026-06-26): **clones independentes**.
Cada lambda é um projeto SAM autocontido, sem acoplamento entre si. A lógica real
fica como `TODO` em `src/handler.py::_process_record`.

## Estrutura alvo

```
apps/microservices/interview/
├── aira-interview-orchestration/      # clone do aira-orchestration, renomeado
└── aira-interview-generate/           # clone do aira-orchestration, renomeado
```

Cada subpasta contém exatamente os mesmos arquivos do `aira-orchestration`:
`README.md`, `pyproject.toml`, `requirements.txt`, `requirements-dev.txt`,
`template.yaml`, `.gitignore`, `src/__init__.py`, `src/handler.py`,
`tests/__init__.py`, `tests/test_handler.py`.

Artefatos gerados (`__pycache__/`, `.pytest_cache/`) **não** são copiados.

## Requisitos

- **SLI-01** — Existe a pasta `apps/microservices/interview/` contendo as duas subpastas.
- **SLI-02** — `aira-interview-orchestration` reproduz o scaffold do `aira-orchestration`
  com todos os identificadores renomeados de `aira-orchestration` → `aira-interview-orchestration`
  (nome do projeto, filas `aira-interview-orchestration-<env>` / `-dlq-<env>`, FunctionName,
  nomes lógicos de recursos no template, textos do README).
- **SLI-03** — `aira-interview-generate` reproduz o scaffold do `aira-orchestration`
  com todos os identificadores renomeados de `aira-orchestration` → `aira-interview-generate`
  (idem SLI-02, filas `aira-interview-generate-<env>` / `-dlq-<env>`).
- **SLI-04** — Cada lambda permanece autocontida e isolada (sem imports cruzados,
  sem template compartilhado), mantendo runtime `python3.13`, arquitetura `arm64`,
  contrato `ReportBatchItemFailures` e parâmetros `Environment`/`BatchSize`/`MaxReceiveCount`.
- **SLI-05** — Os testes pytest de cada lambda passam isoladamente (`pytest` dentro de cada pasta).

## Fora de escopo

- Implementação da lógica de orquestração/geração real (fica como `TODO`).
- Wiring entre as duas lambdas (decisão: clones independentes).
- Deploy / pipelines / IAM além do que o template SAM base já contém.

## Tarefas (implícitas — modo Medium)

1. Criar `apps/microservices/interview/` e as duas subpastas. (SLI-01)
2. Replicar o scaffold em `aira-interview-orchestration` com renomeações. (SLI-02, SLI-04)
3. Replicar o scaffold em `aira-interview-generate` com renomeações. (SLI-03, SLI-04)
4. Rodar `pytest` em cada pasta e confirmar verde. (SLI-05)
