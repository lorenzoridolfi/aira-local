# api-ai-squad-v4-admin — Decisões do usuário (discuss)

Data: 2026-10-05. Pedido: "na api-ai-squad existem endpoints para crudar squad, agente, método e dossiê. Crie os mesmos endpoints nessa nova versão da api. Utilize o padrão da api e não da forma como está implementado na versão api-ai-squad."

Referência de comportamento: v3 do app atual (`apps/api-ai-squad/src/v3/`, `src/ai_crew/{escrita,leitura}.py`) — 4 entidades × 6 rotas (listar, ficha, criar, PUT, DELETE=arquivar, restore). Referência de **padrão de código**: `apps/api-ai-squad-v4` (hexagonal, import-linter, RFC 9457, cursor, escopos, testes unit/integration/e2e).

| ID | Pergunta | Decisão |
| --- | --- | --- |
| A-1 | Onde ficam as rotas de CRUD? E o `/catalog/*` atual do orchestration? | **Novo módulo `app/modules/admin`** com o CRUD de workflow, squad, agent, method e dossiê. O módulo `orchestration` fica **apenas** com endpoints de execução (runs, steps, artifacts, cancel, human-requests, events): as rotas `/api/v1/catalog/*` e o caso de uso `ManageCatalog`/`CatalogWriter` saem do orchestration. |
| A-2 | Quem pode usar o CRUD? | **Somente `mjv-admin`** — leitura e escrita. |
| A-3 | Dossiê do CRUD × dossiê do RAG | **Mesmo recurso** (`ai_crew.dossier`). O CRUD (ficha com índice + fatias, versões, arquivar/restaurar) fica no admin; ingestão de documentos e busca continuam no módulo `dossiers`. Fatias da versão publicada alimentam o RAG (reingestão ao publicar). |
| A-4 | Semântica de versão do PUT | **Igual à v3**: rascunho vigente é reescrito e continua `draft`; publicada gera vN+1 `published`; "nada mudou" não cria versão. |
| A-5 | O que é "workflow" separado de "squad" | **Ciclo de versão do squad**: `/admin/squads` faz o CRUD do conteúdo (papéis, fases, elenco); `/admin/workflows/{key}` lista versões, publica rascunho, ativa/volta versão e expõe a configuração de execução por etapa (`completion_criteria`, `max_delegations`) e por método (`output_schema`) — as tabelas `orch_*_settings`. |
| A-6 | Em que acervo a escrita cai | **Compartilhado + cliente**: sem `x-customer-id` → acervo compartilhado da MJV (`tenant_id IS NULL`), como a v3; com `x-customer-id` → acervo daquele cliente. Leitura mostra o acervo do escopo escolhido. |
