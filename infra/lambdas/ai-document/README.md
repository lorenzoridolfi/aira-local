# Lambda: ai-document

Disparada por `s3:ObjectCreated:*` no bucket `aira-assets-{env}`, prefixo `tenant/*/assets/*`.
Inicia a execução da state machine `VectorizeAsset` com o objeto como entrada.

Implementação entra junto com a US que exercita o upload de documentos (Épico 5).
