# Step Functions — definições ASL

Cada state machine vive em um arquivo `*.asl.json` versionado aqui.
O CDK ministack (`infra/cdk`) consome esses arquivos para staging/prod —
recursos rodam direto na AWS real (não usamos LocalStack para dev local).

Máquinas planejadas:

- `vectorize-asset.asl.json` — pipeline de indexação (parse → chunk → embed → upsert → mark ready).
- `generate-synthetic-personas.asl.json` — geração em lote de personas sintéticas.
- `run-research.asl.json` — execução de pesquisa (fan-out de entrevistas + síntese).

Cada arquivo é adicionado junto com a US que o utiliza.
