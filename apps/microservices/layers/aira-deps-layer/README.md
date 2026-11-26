# aira-deps-layer

Lambda Layer compartilhado (Python 3.13 / **arm64**) com as dependências usadas
pelas funções de personas e embeddings.

## O que vem no layer

| Categoria              | Pacotes                                  |
| ---------------------- | ---------------------------------------- |
| Banco de dados / ORM   | `sqlalchemy`, `psycopg2-binary`, `pgvector` |
| LLM                    | `openai`                                 |
| Cache / job store      | `redis` (redis-py)                       |
| Validação / modelos    | `pydantic`                               |
| Extração de conteúdo   | `pypdf` (PDF), `python-docx` (DOCX), `openpyxl` (XLSX) |

> **CSV** é coberto pela stdlib (módulo `csv`) — não precisa de pacote.
>
> **boto3 / botocore** **não** entram no layer: já são fornecidos pelo runtime
> gerenciado do Lambda (`python3.13`). Empacotá-los só consumiria o limite de
> 250 MB (descompactado) somado entre todos os layers + a função.

As versões em [`dependencies/requirements.txt`](dependencies/requirements.txt)
estão alinhadas com `apps/api-personas-sinteticas-quali/requirements.txt`.

## Build e deploy

O build precisa rodar em ambiente compatível com o Lambda arm64 (manylinux
aarch64), por isso use `--use-container`:

```bash
cd apps/microservices/layers/aira-deps-layer

# Build dentro de container Lambda-like (garante wheels arm64 corretos)
sam build --use-container

# Deploy (publica a LayerVersion e exporta o ARN)
sam deploy --guided \
  --stack-name aira-deps-layer-dev \
  --parameter-overrides Environment=dev \
  --capabilities CAPABILITY_IAM \
  --resolve-s3
```

O stack exporta o ARN da versão como `aira-deps-layer-arn-<env>`.

## Como uma Lambda usa o layer

Em qualquer `template.yaml` de função, referencie o ARN exportado:

```yaml
Globals:
  Function:
    Runtime: python3.13
    Architectures: [arm64] # deve bater com o layer (arm64)

Resources:
  PersonaGenerateFunction:
    Type: AWS::Serverless::Function
    Properties:
      # ...
      Layers:
        - !ImportValue
            "Fn::Sub": "aira-deps-layer-arn-${Environment}"
```

A função então importa normalmente (`import openai`, `from pgvector.sqlalchemy
import Vector`, etc.) sem precisar listar esses pacotes no próprio
`requirements.txt`.

> **Atenção:** a arquitetura da função (`Architectures`) precisa ser **arm64**,
> igual à do layer. Misturar arm64 e x86_64 causa falha de import dos pacotes
> com binário nativo (`psycopg2`, `pydantic-core`).
