# Plano de Implementacao — pgvector (Busca Semantica)
<i>Criado em 11/05/2026</i>

## Contexto

O `api-app` precisa de busca semantica para recuperar trechos de documentos relevantes a partir
de queries em linguagem natural. A estrategia escolhida e usar **pgvector** como backend vetorial
unico (dev, staging e prod), eliminando a necessidade de servicos externos como Pinecone ou
AWS S3 Vectors.

A extensao pgvector roda dentro do mesmo Postgres ja existente na infraestrutura, sem adicionar
novos containers ou servicos gerenciados.

A geracao de embeddings e **agnostica ao provider** — qualquer servico que implemente a interface
`EmbeddingPort` pode ser plugado via env var. O provider default e **Cohere Embed v4
via AWS Bedrock**.

---

## Decisoes Confirmadas

| Decisao | Valor |
|---------|-------|
| Provider de embedding (default) | Cohere Embed v4 via AWS Bedrock |
| Arquitetura de provider | Agnostica — selecionado por env var `EMBEDDING_PROVIDER` |
| Dimensoes do vetor | Configuravel via `EMBEDDING_DIMENSIONS` (default: 1536) |
| Gerenciamento da tabela | Fora do Prisma (raw SQL migrations) |
| Tipo de indice | IVFFlat |
| Ambiente | Dev + Staging + **Prod** (pgvector e o backend unico) |
| Troca de provider | Exige redeploy + re-indexacao se dimensao mudar |

---

## Design Agnostico — Provider de Embedding

### Selecao por Env Var

```bash
# Seleciona o provider (obrigatorio)
EMBEDDING_PROVIDER=bedrock        # ou: openai, azure

# Dimensao do vetor (deve coincidir com o modelo escolhido)
EMBEDDING_DIMENSIONS=1536

# Configs especificas por provider (apenas do provider ativo sao obrigatorias)
# --- Bedrock ---
BEDROCK_EMBEDDING_MODEL_ID=cohere.embed-v4:0
BEDROCK_AWS_PROFILE=546494700342_AIRA-DEV
AWS_REGION=us-east-1

# --- OpenAI ---
OPENAI_API_KEY=sk-...
OPENAI_EMBEDDING_MODEL=text-embedding-3-small

# --- Azure OpenAI ---
AZURE_OPENAI_ENDPOINT=https://xxx.openai.azure.com
AZURE_OPENAI_API_KEY=...
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-3-small
```

### Factory Pattern

```typescript
// infrastructure/vectors/embedding.factory.ts
export function createEmbeddingAdapter(provider: EmbeddingProvider): EmbeddingPort {
  switch (provider) {
    case 'bedrock':
      return new BedrockEmbeddingAdapter();
    case 'openai':
      return new OpenAIEmbeddingAdapter();
    case 'azure':
      return new AzureEmbeddingAdapter();
    default:
      throw new Error(`Unknown EMBEDDING_PROVIDER: ${provider}`);
  }
}
```

### Validacao no Startup

O adapter escolhido **valida no startup** que a dimensao retornada pelo modelo coincide com
`EMBEDDING_DIMENSIONS`. Se houver mismatch, a aplicacao falha com erro explicito:

```
FATAL: Embedding provider "openai" retorna 1536 dimensoes, mas EMBEDDING_DIMENSIONS=1024.
       Ajuste a env var ou troque o modelo.
```

### Tabela de Providers Suportados

| Provider | Model ID | Dimensoes | Preco / 1M tokens | Autenticacao |
|----------|----------|-----------|-------------------|--------------|
| `bedrock` | `cohere.embed-v4:0` | 1536 | $0.010 | IAM Role / AWS Profile |
| `openai` | `text-embedding-3-small` | 1536 | $0.020 | API Key |
| `openai` | `text-embedding-3-large` | 3072 | $0.130 | API Key |
| `azure` | `text-embedding-3-small` (deployment) | 1536 | $0.020 | API Key + Endpoint |

### Impacto de Troca de Provider

| Cenario | Acao necessaria |
|---------|-----------------|
| Trocar provider com **mesma dimensao** | Alterar env vars + redeploy. Nao precisa re-indexar (embeddings ja existentes continuam validos se modelo for compativel, porem recall pode degradar) |
| Trocar provider com **dimensao diferente** | Alterar env vars + re-criar tabela com nova dimensao + re-indexar todos os documentos (custo de API + tempo) |

**Recomendacao:** tratar troca de dimensao como migration destrutiva. Documentar como runbook.

---

## Analise de Custos (Provider Default: Bedrock/Cohere Embed v4)

| Item | Valor |
|------|-------|
| Preco `cohere.embed-v4:0` | **$0.010 / 1M tokens** |
| Tokens por pagina tipica (~500 palavras) | ~700 tokens |
| Custo para indexar 1.000 paginas | ~$0.007 |
| Custo para indexar 100.000 paginas | ~$0.70 |
| Custo de query (1 embedding por busca) | desprezivel (~$0.000007) |

### Vantagens do Bedrock como default

- **50% mais barato** que OpenAI ($0.010 vs $0.020 por 1M tokens)
- **Billing consolidado** na mesma conta AWS
- **Sem API key extra** — autentica via IAM Role ou AWS Profile (`BEDROCK_AWS_PROFILE`)
- **1536 dims** — melhor qualidade semantica, storage razoavel (~6KB/vetor)

### Mitigacoes de custo (aplicaveis a qualquer provider)

- **Cache de embeddings:** deduplicacao por hash SHA-256 do conteudo
- **Batch requests:** enviar multiplos textos por request (limites variam por provider)
- **Updates parciais:** so reprocessar chunks que mudaram
- **Chunk size controlado:** limitar a 512 tokens
- **Monitoramento:** metricas de tokens consumidos por provider

### Infra (Postgres)

- Armazenamento (1024 dims): 1 vetor = ~4KB. 1M vetores ~ 4GB + indice ~ 12GB total
- Armazenamento (1536 dims): 1 vetor = ~6KB. 1M vetores ~ 6GB + indice ~ 18GB total
- Em RDS (prod): `db.t4g.medium` suporta ambos confortavelmente

---

## Arquitetura

```
+---------------------------------------------------------+
|                    application/                          |
|  +---------------------------------------------------+  |
|  | IndexDocumentUseCase (orquestra chunking + embed) |  |
|  | SemanticSearchUseCase (embed query + busca)       |  |
|  +----------------+------------------+---------------+  |
|                   |                  |                   |
|            +------v------+    +------v------+           |
|            | EmbeddingPort|    | VectorsPort |           |
|            +------+------+    +------+------+           |
+--------------------|-----------------|-------------------+
                     |                 |
+--------------------|-----------------|-------------------+
|              infrastructure/         |                   |
|                    |                 |                   |
|  +-----------------v---------------+ |                  |
|  | EmbeddingFactory                | |                  |
|  |   bedrock -> BedrockAdapter     | |                  |
|  |   openai  -> OpenAIAdapter      | |                  |
|  |   azure   -> AzureAdapter       | |                  |
|  +---------------------------------+ |                  |
|                              +-------v--------------+   |
|                              | PgVectorRepository   |   |
|                              | (raw SQL + pg)       |   |
|                              +----------------------+   |
+---------------------------------------------------------+
```

---

## Interfaces e Contratos

```typescript
// application/ports/embedding.port.ts
export const EMBEDDING_PORT = Symbol('EMBEDDING_PORT');

export type EmbeddingInputType = 'search_document' | 'search_query';

export interface EmbeddingPort {
  embed(texts: string[], inputType: EmbeddingInputType): Promise<number[][]>;
  embedSingle(text: string, inputType: EmbeddingInputType): Promise<number[]>;
  readonly dimensions: number;
  readonly maxBatchSize: number;
}

// application/ports/vectors.port.ts
export const VECTORS_PORT = Symbol('VECTORS_PORT');

export interface VectorsPort {
  upsert(records: VectorRecord[]): Promise<void>;
  query(params: VectorQueryParams): Promise<VectorQueryResult[]>;
  deleteByAsset(tenantId: string, assetId: string): Promise<number>;
  deleteByVector(tenantId: string, vectorId: string): Promise<void>;
}

export interface VectorRecord {
  vectorId: string;
  tenantId: string;
  workspaceId: string;
  assetId: string;
  chunkOrdinal: number;
  contentHash: string;
  embedding: number[];
  metadata: Record<string, unknown>;
}

export interface VectorQueryParams {
  tenantId: string;
  embedding: number[];
  topK: number;
  minScore?: number;        // default 0.7
  workspaceId?: string;     // filtro opcional
}

export interface VectorQueryResult {
  vectorId: string;
  score: number;
  metadata: Record<string, unknown>;
}
```

### Contrato do EmbeddingPort — Regras

1. `embed()` sempre retorna arrays de exatamente `dimensions` elementos
2. `inputType` permite ao adapter diferenciar indexacao de query (Cohere exige; OpenAI ignora)
3. `maxBatchSize` informa o limite do provider (use case respeita ao fazer chunked calls)
4. Se o provider nao suportar `inputType`, o adapter ignora silenciosamente

---

## Estrutura de Arquivos

```
docker/postgres/
|-- Dockerfile                                  <- trocar base para pgvector/pgvector:pg16
+-- init/
    |-- 01-create-databases.sh                  <- existente (sem alteracao)
    +-- 02-enable-pgvector.sql                  <- NOVO

apps/api-app/
|-- sql/
|   +-- migrations/
|       +-- 001-create-vector-store.sql         <- NOVO (migration manual, fora do Prisma)
|
+-- src/
    |-- config/
    |   |-- env.ts                              <- adicionar EMBEDDING_PROVIDER, EMBEDDING_DIMENSIONS, etc.
    |   +-- constants.ts                        <- adicionar VECTOR_MIN_SCORE, VECTOR_DEFAULT_TOP_K
    |
    |-- application/
    |   |-- ports/
    |   |   |-- embedding.port.ts               <- NOVO (interface agnostica)
    |   |   +-- vectors.port.ts                 <- NOVO
    |   +-- vectors/
    |       |-- index-document.usecase.ts       <- NOVO
    |       +-- semantic-search.usecase.ts      <- NOVO
    |
    +-- infrastructure/
        +-- vectors/
            |-- embedding.factory.ts            <- NOVO (factory por env var)
            |-- bedrock-embedding.adapter.ts    <- NOVO (implementa EmbeddingPort)
            |-- openai-embedding.adapter.ts     <- NOVO (implementa EmbeddingPort)
            |-- azure-embedding.adapter.ts      <- NOVO (implementa EmbeddingPort)
            |-- pgvector.repository.ts          <- NOVO (implementa VectorsPort)
            +-- s3-vectors.adapter.ts           <- REMOVER
```

---

## Configuracao (env.ts)

```typescript
// Novas env vars
EMBEDDING_PROVIDER: z.enum(['bedrock', 'openai', 'azure']).default('bedrock'),
EMBEDDING_DIMENSIONS: z.coerce.number().int().min(256).max(4096).default(1536),

// Bedrock (obrigatorias quando EMBEDDING_PROVIDER=bedrock)
BEDROCK_EMBEDDING_MODEL_ID: z.string().default('cohere.embed-v4:0'),
BEDROCK_AWS_PROFILE: z.string().optional(),

// OpenAI (obrigatorias quando EMBEDDING_PROVIDER=openai)
OPENAI_API_KEY: z.string().optional(),
OPENAI_EMBEDDING_MODEL: z.string().optional(),

// Azure (obrigatorias quando EMBEDDING_PROVIDER=azure)
AZURE_OPENAI_ENDPOINT: z.string().url().optional(),
AZURE_OPENAI_API_KEY: z.string().optional(),
AZURE_OPENAI_EMBEDDING_DEPLOYMENT: z.string().optional(),
```

Validacao condicional: no startup, a factory valida que as env vars do provider ativo estao presentes.

---

## Migration (Raw SQL)

```sql
-- apps/api-app/sql/migrations/001-create-vector-store.sql
-- NOTA: ${EMBEDDING_DIMENSIONS} deve ser substituido no apply (default: 1536)

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE vector_store (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL,
  workspace_id    UUID NOT NULL,
  asset_id        UUID NOT NULL,
  chunk_ordinal   INT NOT NULL,
  content_hash    TEXT NOT NULL,
  embedding       vector(1536) NOT NULL,
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (tenant_id, asset_id, chunk_ordinal)
);

CREATE INDEX idx_vector_store_tenant ON vector_store(tenant_id);
CREATE INDEX idx_vector_store_asset ON vector_store(tenant_id, asset_id);

CREATE INDEX idx_vector_store_embedding ON vector_store
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

ALTER TABLE vector_store ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vector_store
  USING (tenant_id = current_setting('app.current_tenant_id')::UUID);
```

---

## Docker — Alteracao no Dockerfile

```dockerfile
# docker/postgres/Dockerfile
FROM pgvector/pgvector:pg16

COPY init/ /docker-entrypoint-initdb.d/
RUN chmod +x /docker-entrypoint-initdb.d/*.sh

EXPOSE 5432
```

---

## Seguranca

| Ponto | Abordagem |
|-------|-----------|
| Isolamento DB | RLS + `tenant_id` obrigatorio em toda query |
| Filtro pre-ANN | `WHERE tenant_id = $1` antes do calculo de distancia |
| Credenciais | Env vars validadas no startup; nunca logadas |
| Provider auth | Bedrock: IAM. OpenAI/Azure: API Key via env var |
| Rate limiting | Backoff exponencial no adapter; queue para bulk |

---

## Pontos de Atencao para Producao

| Tema | Detalhe |
|------|---------|
| **IVFFlat requer retrain** | `REINDEX INDEX idx_vector_store_embedding` apos bulk ingestion |
| **`lists` parameter** | Comecar com 100 (bom ate ~10k). Recriar com 224 ao atingir 50k+ |
| **`probes` em runtime** | `SET ivfflat.probes = 10` por sessao para recall ~95% |
| **Backup** | Embeddings custam dinheiro para regenerar — incluir no pg_dump |
| **Troca de provider** | Se dimensao mudar: DROP TABLE + re-criar + re-indexar tudo |
| **Validacao de dimensao** | Adapter valida no startup que modelo retorna dims == config |

---

## Estrategia de Migrations em Producao

- Step no CI/CD que executa os `.sql` de `apps/api-app/sql/migrations/` em ordem
- Controle via tabela `_vector_migrations` (id, filename, applied_at)
- Idempotencia: `CREATE EXTENSION IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`
- Troca de dimensao: migration especifica com DROP + re-create (documentar como runbook)

---

## Dependencias Novas

| Pacote | Provider | Motivo |
|--------|----------|--------|
| `@aws-sdk/client-bedrock-runtime` | bedrock | Chamar Cohere via Bedrock (mesmo ecossistema do S3) |
| `openai` | openai | SDK oficial OpenAI |
| `@azure/openai` | azure | SDK oficial Azure OpenAI |
| `pg` | todos | Driver Postgres para raw queries vetoriais |
| `pgvector` (npm) | todos | Serializar/deserializar vetores |

> **Nota:** Apenas o SDK do provider ativo precisa estar instalado. Os demais podem ser `optionalDependencies` ou instalados sob demanda. Para simplificar, recomenda-se instalar todos (overhead de bundle e desprezivel).

---

## Estrategia de Testes Unitarios

### Estrutura de Arquivos de Teste

```
src/
|-- application/
|   +-- vectors/
|       +-- __tests__/
|           |-- index-document.usecase.spec.ts
|           +-- semantic-search.usecase.spec.ts
+-- infrastructure/
    +-- vectors/
        +-- __tests__/
            |-- embedding.factory.spec.ts
            |-- bedrock-embedding.adapter.spec.ts
            |-- openai-embedding.adapter.spec.ts
            |-- azure-embedding.adapter.spec.ts
            +-- pgvector.repository.spec.ts
```

### Fakes e Mocks

| Dependencia | Fake/Mock |
|-------------|-----------|
| `EmbeddingPort` | `FakeEmbeddingAdapter` — retorna vetor deterministico de N dimensoes baseado no hash do texto |
| `VectorsPort` | `InMemoryVectorRepository` — array em memoria com cosine similarity |
| `BedrockRuntimeClient` | `aws-sdk-client-mock` |
| `OpenAI` | Jest mock do SDK |
| `AzureOpenAI` | Jest mock do SDK |
| `pg.Pool` | Mock do pool |

### Cenarios — Use Cases

**IndexDocumentUseCase:**
- deve gerar embeddings e persistir vetores para documento com multiplos chunks
- deve usar `inputType: 'search_document'` ao chamar EmbeddingPort
- deve calcular content_hash e pular chunks que ja existem (deduplicacao)
- deve rejeitar documento sem tenantId (DomainError)
- deve deletar vetores antigos do asset antes de re-indexar
- deve respeitar `maxBatchSize` do adapter (chunked calls)
- deve validar que embedding retornado tem dimensao == EMBEDDING_DIMENSIONS

**SemanticSearchUseCase:**
- deve usar `inputType: 'search_query'` ao chamar EmbeddingPort
- deve filtrar por tenantId obrigatoriamente
- deve filtrar por workspaceId quando informado
- deve respeitar topK e minScore
- deve retornar array vazio quando nenhum resultado atinge minScore
- deve rejeitar query sem tenantId (DomainError)
- deve retornar resultados ordenados por score descendente

### Cenarios — Factory

**EmbeddingFactory:**
- deve retornar BedrockEmbeddingAdapter quando `EMBEDDING_PROVIDER=bedrock`
- deve retornar OpenAIEmbeddingAdapter quando `EMBEDDING_PROVIDER=openai`
- deve retornar AzureEmbeddingAdapter quando `EMBEDDING_PROVIDER=azure`
- deve lancar erro para provider desconhecido
- deve validar que env vars obrigatorias do provider ativo estao presentes

### Cenarios — Adapters (cada um)

**Contrato comum (todos os adapters devem passar):**
- deve retornar array de vetores com exatamente `dimensions` elementos
- deve suportar batch de multiplos textos
- deve respeitar `maxBatchSize` (retornar erro ou particionar internamente)
- deve tratar erro transiente com retry (ThrottlingException / 429)
- deve propagar erro permanente sem retry (ValidationException / 400)
- deve aceitar `inputType` sem erro (mesmo que ignore)

**Bedrock-especifico:**
- deve serializar `input_type` no body do Cohere
- deve usar `search_document` e `search_query` corretamente

**OpenAI-especifico:**
- deve ignorar `inputType` (OpenAI nao diferencia)
- deve usar `model` configurado na env var

**Azure-especifico:**
- deve usar deployment name ao inves de model ID
- deve apontar para o endpoint correto

### Cenarios — PgVectorRepository

- deve formatar vetor no formato pgvector (`[0.1,0.2,...]`)
- deve incluir `SET ivfflat.probes` antes da query
- deve filtrar por `tenant_id` em toda operacao
- deve rejeitar embedding com dimensao diferente da tabela

### Comando de Execucao

```bash
cd apps/api-app
pnpm test                          # todos os unitarios
pnpm test -- --watch               # watch mode
pnpm test -- --coverage            # cobertura
```

---

## Testes de Integracao

### Pre-requisitos

- Postgres com pgvector rodando (`docker compose up postgres`)
- Credenciais AWS configuradas (para teste com Bedrock real)
- Migration aplicada

### Cenarios

**PgVectorRepository (Postgres real):**
- deve inserir e recuperar vetor por similaridade cosine
- deve respeitar isolamento de tenant (tenant A nao ve vetores de tenant B)
- deve fazer upsert (atualizar embedding quando chunk_ordinal ja existe)
- deve deletar todos os vetores de um asset
- deve respeitar `probes` configurado

**BedrockEmbeddingAdapter (Bedrock real):**
- deve gerar embedding de 1536 dimensoes para texto em portugues
- deve gerar embeddings em batch
- deve retornar erro tratavel quando throttled

**Teste de isolamento de tenant (RLS):**

```typescript
it('tenant A nao deve ver vetores de tenant B', async () => {
  await repo.upsert([vectorTenantA]);

  const results = await repo.query({
    tenantId: TENANT_B_ID,
    embedding: queryVector,
    topK: 10,
  });

  expect(results).toHaveLength(0);
});
```

**Teste de validacao de dimensao:**

```typescript
it('deve rejeitar embedding com dimensao incorreta', async () => {
  const wrongDims = new Array(512).fill(0.1); // config espera 1536

  await expect(
    repo.upsert([{ ...validRecord, embedding: wrongDims }])
  ).rejects.toThrow();
});
```

### Comando

```bash
cd apps/api-app
pnpm test:integration
```

---

## Protocolo de Testes Manuais

### Pre-requisitos

```bash
# 1. Subir infraestrutura
docker compose up -d

# 2. Aplicar migration
psql -h localhost -U aira -d aira_app -f apps/api-app/sql/migrations/001-create-vector-store.sql

# 3. Verificar extensao
psql -h localhost -U aira -d aira_app -c "SELECT extversion FROM pg_extension WHERE extname = 'vector';"

# 4. Configurar provider (exemplo Bedrock)
export EMBEDDING_PROVIDER=bedrock
export EMBEDDING_DIMENSIONS=1536
export BEDROCK_EMBEDDING_MODEL_ID=cohere.embed-v4:0
export BEDROCK_AWS_PROFILE=546494700342_AIRA-DEV
export AWS_REGION=us-east-1

# 5. Iniciar API
cd apps/api-app && pnpm dev
```

---

### Teste 1 — Verificar pgvector funcional

```bash
psql -h localhost -U aira -d aira_app -c "
  INSERT INTO vector_store (tenant_id, workspace_id, asset_id, chunk_ordinal, content_hash, embedding)
  VALUES (
    '00000000-0000-4000-a000-000000000001',
    '00000000-0000-4000-b000-000000000001',
    '00000000-0000-4000-c000-000000000001',
    0, 'test-hash',
    (SELECT array_agg(random())::vector(1536) FROM generate_series(1, 1536))
  );
"

psql -h localhost -U aira -d aira_app -c "
  SELECT id, 1 - (embedding <=> (SELECT embedding FROM vector_store LIMIT 1)) AS score
  FROM vector_store
  ORDER BY embedding <=> (SELECT embedding FROM vector_store LIMIT 1)
  LIMIT 5;
"
```

**Esperado:** score = 1.0 para o proprio vetor

---

### Teste 2 — Gerar embedding via provider configurado

```bash
# Bedrock
aws bedrock-runtime invoke-model \
  --model-id cohere.embed-v4:0 \
  --content-type application/json \
  --body '{"texts": ["teste de embedding"], "input_type": "search_document", "truncate": "END"}' \
  /tmp/embed-response.json

cat /tmp/embed-response.json | python3 -c "
import json, sys
data = json.load(sys.stdin)
print(f'Dimensoes: {len(data[\"embeddings\"][0])}')
"
```

**Esperado:** `Dimensoes: 1536`

---

### Teste 3 — Fluxo completo via API

```bash
export API=http://localhost:3001
export TOKEN="<jwt-valido>"

# Indexar
curl -s -X POST "$API/vectors/index" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "assetId": "00000000-0000-4000-c000-000000000001",
    "workspaceId": "00000000-0000-4000-b000-000000000001",
    "chunks": [
      "O contrato de manutencao preventiva deve ser renovado anualmente.",
      "A equipe tecnica realiza vistorias mensais nos equipamentos.",
      "Os custos de manutencao corretiva sao 3x maiores que preventiva."
    ]
  }' | jq .

# Buscar
curl -s -X POST "$API/vectors/search" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query": "quanto custa manutencao?", "topK": 3, "minScore": 0.5}' | jq .
```

**Esperado:** chunk sobre custos com maior score

---

### Teste 4 — Isolamento de tenant

```bash
# Tenant A indexa
curl -s -X POST "$API/vectors/index" \
  -H "Authorization: Bearer $TOKEN_A" \
  -H "Content-Type: application/json" \
  -d '{"assetId": "asset-a", "workspaceId": "ws-a", "chunks": ["dado confidencial tenant A"]}' | jq .

# Tenant B busca
curl -s -X POST "$API/vectors/search" \
  -H "Authorization: Bearer $TOKEN_B" \
  -H "Content-Type: application/json" \
  -d '{"query": "dado confidencial", "topK": 10}' | jq .

# Esperado: array vazio
```

---

### Teste 5 — Deduplicacao

```bash
# Indexar mesmo documento 2x
curl -s -X POST "$API/vectors/index" ... # mesmos chunks
curl -s -X POST "$API/vectors/index" ... # mesmos chunks

psql -h localhost -U aira -d aira_app -c "
  SELECT count(*) FROM vector_store WHERE asset_id = '<asset-id>';
"
# Esperado: nao duplicou
```

---

### Teste 6 — Validacao de dimensao no startup

```bash
# Configurar dimensao incompativel
export EMBEDDING_DIMENSIONS=512
export EMBEDDING_PROVIDER=bedrock
export BEDROCK_EMBEDDING_MODEL_ID=cohere.embed-v4:0

cd apps/api-app && pnpm dev
# Esperado: FATAL no startup indicando mismatch (1536 != 512)
```

---

### Checklist de Validacao Manual

| # | Cenario | Esperado | OK? |
|---|---------|----------|-----|
| 1 | pgvector extension instalada | `extversion` retorna versao | |
| 2 | Embedding retorna dimensao correta | `len == EMBEDDING_DIMENSIONS` | |
| 3 | Inserir + buscar vetor | score = 1.0 para o proprio | |
| 4 | Indexar documento via API | 200 + vetores no banco | |
| 5 | Buscar por similaridade | resultados ordenados | |
| 6 | Tenant B nao ve Tenant A | array vazio | |
| 7 | Re-indexar nao duplica | count estavel | |
| 8 | Dimensao incorreta no startup | FATAL com mensagem clara | |
| 9 | Provider indisponivel | erro tratavel (503) | |

---

### Teste E2E automatizado

```bash
node apps/api-app/test/e2e/vectors/vector-test.js
```

---

## Plano de Execucao (PRs)

| PR | Escopo | ~Linhas | Status |
|----|--------|---------|--------|
| **PR 1** — Infra + DDL | Dockerfile, init script, migration SQL, env vars, constantes | ~120 | ✅ Concluido |
| **PR 2** — Ports + Factory + Adapters | `EmbeddingPort`, `VectorsPort`, factory, `BedrockAdapter`, `OpenAIAdapter`, `AzureAdapter`, testes unitarios dos adapters | ~350 | ✅ Concluido |
| **PR 3** — Use cases | `IndexDocumentUseCase`, `SemanticSearchUseCase`, testes unitarios | ~300 | ✅ Concluido |
| **PR 4** — Integracao + cleanup | Testes integracao (RLS, Bedrock real), remover `s3-vectors.adapter.ts`, wiring no module | ~200 | Pendente |

---

## Decisoes de Implementacao — PR 3

Decisoes tecnicas tomadas durante a implementacao dos use cases (2026-05-26):

### Estrategia de Re-indexacao

Adotado **delete-before-reindex**: ao indexar um documento, todos os vetores existentes do asset
sao removidos antes de inserir os novos. Motivo: mais simples que diff por hash, evita vetores
orfaos de chunks que foram removidos ou reordenados. O tradeoff e que re-indexar um documento
com 1 chunk alterado regenera todos os embeddings — aceitavel dado o custo baixo por pagina (~$0.007/1000 paginas).

### Deduplicacao

Cada chunk recebe um `contentHash` (SHA-256 do texto). O hash e persistido no `vector_store`
para futura otimizacao (skip de chunks inalterados), mas na v1 a estrategia e sempre
delete + re-insert do asset inteiro. A otimizacao de skip por hash fica para iteracao futura
se o volume justificar.

### Batching

O `IndexDocumentUseCase` particiona os chunks em lotes de `adapter.maxBatchSize` antes de
chamar `EmbeddingPort.embed()`. Isso respeita os limites de cada provider:
- Bedrock/Cohere: 96 textos por request
- OpenAI: 2048
- Azure: 2048

### Erros Tipados

Criados em `domain/errors/vector-errors.ts`:
- `MissingTenantError` (extends `ValidationError`, httpStatus 422) — tenantId ausente
- `EmbeddingDimensionMismatchError` (httpStatus 500) — dimensao do vetor retornado != config

### Validacao de Dimensao em Runtime

O use case valida que cada embedding retornado tem exatamente `adapter.dimensions` elementos.
Isso captura mismatches entre o modelo configurado e o `EMBEDDING_DIMENSIONS` da env var em
tempo de indexacao, mesmo quando o adapter nao validou no startup (ex: provider novo sem
teste de dimensao).

### Test Runner

Testes unitarios rodam com **Vitest** (nao Jest). O `vitest.config.ts` usa `unplugin-swc` para
resolver decorators do NestJS. O script `"test": "jest"` no package.json e legado e nao
funciona sem `ts-jest` ou `@swc/jest` configurado — usar `npx vitest run` diretamente.

### Cobertura de Testes (19 testes)

- `IndexDocumentUseCase`: 10 testes (happy path, batching, deduplicacao, erros, validacao)
- `SemanticSearchUseCase`: 9 testes (filtragem tenant/workspace, topK, minScore, erros)
- Fakes reutilizaveis: `FakeEmbeddingAdapter` (vetor deterministico por hash) + `InMemoryVectorRepository` (cosine similarity em memoria)

---

## Fora do Escopo

- Chunking de documentos (sera definido na US de ingestao)
- API REST de busca semantica (sera outra US — presentation layer)
- Re-ranking de resultados
- Multi-provider por tenant (cada tenant escolhendo seu provider)
- Hot-swap de provider sem redeploy
- Suporte a modelos locais (Ollama, etc.)
- Otimizacao de skip por hash (somente re-embeddar chunks alterados) — iteracao futura
