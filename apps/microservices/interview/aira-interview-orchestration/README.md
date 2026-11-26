# aira-interview-orchestration

Microsserviço serverless da plataforma Aira: uma função **AWS Lambda (Python 3.13)**
disparada por uma fila **SQS**, ponto de entrada para orquestração assíncrona do domínio
de entrevistas.

> Projeto autocontido e isolado. Não compartilha código nem convenções com as demais
> lambdas do repositório.

## Estrutura

```
aira-interview-orchestration/
├── src/
│   ├── __init__.py
│   └── handler.py          # lambda_handler: processa o lote SQS com falha parcial
├── tests/
│   ├── __init__.py
│   └── test_handler.py     # pytest: sucesso, falha parcial, JSON inválido, lote vazio
├── template.yaml           # SAM: fila SQS + DLQ + função + event source mapping
├── requirements.txt        # deps de runtime (boto3 vem do runtime gerenciado)
├── requirements-dev.txt    # deps de desenvolvimento (pytest)
├── pyproject.toml          # metadados + config do pytest
└── .gitignore
```

## Como funciona

A fila `aira-interview-orchestration-<env>` dispara a Lambda em lotes (`BatchSize`, padrão 10).
O handler processa cada mensagem isoladamente e devolve o contrato
`ReportBatchItemFailures`:

```json
{ "batchItemFailures": [{ "itemIdentifier": "<messageId>" }] }
```

Apenas as mensagens com erro retornam à fila; após exceder `maxReceiveCount`
(padrão 5) elas seguem para a DLQ `aira-interview-orchestration-dlq-<env>`.

A lógica de orquestração real entra em `src/handler.py::_process_record`.

## Desenvolvimento

Requer **Python 3.13**.

```bash
# ambiente
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt

# testes
pytest
```

## Infra (AWS SAM)

```bash
sam validate          # valida o template
sam build             # empacota a função
sam deploy --guided   # primeiro deploy (cria fila, DLQ, função e mapping)
```

Parâmetros do template: `Environment` (dev|staging|prod), `BatchSize`, `MaxReceiveCount`.

### Publicar uma mensagem de teste na fila

```bash
aws sqs send-message \
  --queue-url "$(aws cloudformation describe-stacks \
      --stack-name aira-interview-orchestration \
      --query 'Stacks[0].Outputs[?OutputKey==`QueueUrl`].OutputValue' --output text)" \
  --message-body '{"task": "ping"}'
```
