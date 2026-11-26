# Upload E2E Test

Script manual para testar o fluxo completo de chunked upload contra a API rodando localmente.

## Como executar

```bash
# Pré-requisitos: API rodando (porta 3001) + LocalStack (porta 4566)
node apps/api-app/test/e2e/uploads/upload-test.js
```

## Por que este diretório existe fora de `src/`

1. **Fora de `src/`** — não é codigo de producao, nao deve ser compilado nem incluido no bundle
2. **Fora de `presentation/`** — não e uma camada da aplicacao; scripts manuais de teste violam a separacao de responsabilidades
3. **Nao polui `dist/`** — evita que o build do TypeScript gere artefatos de teste desnecessarios
4. **Convencao `test/e2e/`** — agrupa testes que dependem da stack completa (API + banco + S3) separados dos testes unitarios

## Arquivos

| Arquivo | Descricao |
|---------|-----------|
| `upload-test.js` | Script que executa initiate, upload de partes, complete e status |
| `test-file.pdf` | PDF usado como fixture de teste (deve ser um PDF valido para verificar visualizacao) |

## Saida esperada

Ao final da execucao o script exibe a URL do arquivo no LocalStack para verificacao no navegador:

```
📎 Visualizar no navegador:
   http://localhost:4566/aira-documents-local/tenants/<tenant-id>/documents/<upload-id>/test-file.pdf
```
