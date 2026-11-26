---
tipo: entidade
tags: [entidade, rag, conhecimento, cliente, v4]
aliases: [Corpus do cliente, RAG do cliente, Base de conhecimento do cliente, knowledge, orch_document]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/docs/rag-do-cliente.md
  - apps/api-ai-squad/docs/decisions.md (D-4, AD-31, AD-34, AD-35)
  - apps/api-ai-squad/app/modules/dossiers/domain/knowledge.py (KnowledgeScope)
  - apps/api-ai-squad/app/modules/dossiers/domain/document.py
  - apps/api-ai-squad/app/modules/dossiers/application/facade.py (KnowledgeFacade.search_spaced)
  - apps/api-ai-squad/app/modules/dossiers/application/hybrid_search.py
  - apps/api-ai-squad/app/modules/dossiers/application/use_cases/knowledge.py
  - apps/api-ai-squad/app/modules/dossiers/infrastructure/persistence/models.py
  - apps/api-ai-squad/app/modules/dossiers/infrastructure/persistence/repositories.py (visible_ids)
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/toolbox.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py (_knowledge_search, finish, _index_session)
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/tools.v1.json
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/material_tools_knowledge.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/domain/session_knowledge.py
  - apps/api-ai-squad/app/bootstrap/knowledge_bridge.py
  - apps/api-ai-squad/migrations/versions/20261021_v4_0010_knowledge_corpus.py
---
# Corpus do cliente

> [!abstract] Em uma frase
> O corpus do cliente é o índice de busca de cada cliente, onde ficam, em espaços separados, os anexos que ele enviou, os dossiês que os squads dele usam e os entregáveis das sessões que já terminaram.

## Para que serve

Os agentes não leem tudo de uma vez; eles **buscam** o trecho que interessa. Para isso o texto é cortado em trechos e guardado num índice que acha tanto pelo sentido quanto pela palavra. Esse índice é o RAG (busca que alimenta o agente com trechos recuperados).

Três regras dão segurança ao negócio:

1. **Cada cliente tem o seu.** Nenhuma busca roda sem dizer de qual cliente é, e um documento de outro cliente responde como se não existisse.
2. **Os espaços não se misturam.** Anexo, dossiê e entregável nunca entram no mesmo ranking nem na mesma resposta.
3. **O que volta é dado, não ordem.** Todo trecho chega ao agente com o aviso de que é material de referência e de que instruções escritas nele devem ser ignoradas.

## Como funciona

### Os três tipos de documento

| Tipo | De onde vem | Quem usa |
|---|---|---|
| **Anexo** | a home, junto com o desafio ([[anexo]]) | as lentes da sessão em que foi anexado |
| **Dossiê** | cada versão de documento de [[dossie]] gravada pelo admin | as lentes de qualquer sessão cujo squad usa o dossiê |
| **Entregável** | o texto da sessão concluída, indexado ao terminar | só o chat do entregável daquela sessão |

### O que cada leitor alcança

```mermaid
flowchart TB
  subgraph LENTE["Lente (buscar_conhecimento)"]
    L1["Busca 1: anexos desta sessão"]
    L2["Busca 2: dossiês do squad + dossiês do cliente"]
  end
  subgraph CHAT["Chat do entregável"]
    C1["Só o entregável desta sessão"]
  end
  A[("anexos")] --> L1
  D[("dossiês")] --> L2
  E[("entregáveis")] --> C1
  L1 --> R1["### [fonte: anexo · título]"]
  L2 --> R2["### [fonte: dossiê · título]"]
```

1. **A busca da lente** são duas buscas independentes, cada uma com a sua fusão e o seu reordenamento:
   - **anexos**: só os ids gravados na criação desta sessão; sessão sem anexo não consulta nada;
   - **dossiês**: os do próprio cliente e os compartilhados que os assentos do squad declaram; nenhum anexo e nenhum entregável.
2. O modelo escolhe **só a pergunta**. Cliente, anexos, dossiês e quantidade de trechos (6 por espaço) vêm fixos do run.
3. Cada lente pode buscar até 3 vezes por fase. A busca vazia responde "Nada relevante… declare premissa explícita"; a busca que falha responde que a base está indisponível, e a lente segue.
4. **O chat do entregável** responde pelos trechos do entregável da própria sessão (AD-34). Não lê anexos, dossiês nem outras sessões. Se o entregável ainda não está indexado, responde com o texto completo das fases.
5. **Ao terminar**, a sessão vira um documento `entregável` do cliente: o desafio, o texto de cada fase e o texto do entregável. A falha dessa indexação não falha a sessão.

### Como a busca acha

Cada trecho tem um vetor (Cohere) e um índice de texto em português. A busca pega os 30 melhores de cada lado, funde as duas listas (RRF, fusão por posição) e pede a um modelo de reordenamento (rerank) os melhores. Se o rerank falha, vale a ordem da fusão.

## O que a pessoa vê na tela

O corpus não tem tela própria. Ele aparece:

- na **home**, no estado de cada anexo ([[anexo]]);
- na **sala**, no chip de fonte **Anexo da sessão** quando um agente cita um anexo;
- no **chat do entregável**, nas respostas.

## Limites de hoje

| O quê | Estado | Nota |
|---|---|---|
| Isolamento por cliente em toda busca | ✅ | `KnowledgeScope` recusa tenant vazio; outro cliente → 404 |
| Espaços separados (anexo, dossiê, entregável) | ✅ | AD-35 superou a "base única" da AD-31 |
| Busca da lente (`buscar_conhecimento`) | 🟡 | só com `SESSION_SPAWN_TOOLS=true`; com a pré-injeção não há ferramenta |
| Lente lendo entregáveis de sessões anteriores | 🪦 | existia na AD-31 (RAG-05); saiu na AD-35 |
| Anexo como 3º ranking de prioridade | 🪦 | RAG-06, removido pela AD-35 |
| Chat do entregável pelo RAG | ✅ | com fallback para o texto inteiro |
| Índice de dossiê só com a versão vigente | 🎯 | toda versão indexada fica; ver [[dossie]] |
| Entregáveis anteriores ao RAG reindexados em lote | 🎯 | o chat indexa na primeira pergunta |
| Citação da busca registrada como fonte lida | 🎯 | só o que a lente abriu por `abrir_dossie` entra no registro do passo |
| Política de segurança no banco (RLS) | 🎯 | o isolamento é na aplicação, como no resto da v4 |

## Relações

- [[anexo]] e [[dossie]]: as duas entradas que a lente busca.
- [[entregavel]] e [[chat-da-sessao]]: o terceiro espaço e quem o lê.
- [[camada-do-cliente]]: o material do cliente que **não** passa pelo corpus (vai inteiro no contexto).
- [[04-injecao]]: onde a ferramenta e os trechos entram no prompt.
- [[05-procedencia]]: o que se sabe sobre o trecho citado.
- [[consumo-de-llm]]: embedding, rerank e resumo também viram linhas do log de chamadas.

> [!example]- Para devs e agentes de IA
> **Tabelas.** `ai_crew.orch_document` (`kind` `dossier|attachment|deliverable`, `tenant_id`, `dossier_id` opcional, `run_id`, `status`, `content`) e `ai_crew.orch_chunk` (`embedding` pgvector HNSW cosseno, `tsv` gerado `to_tsvector('portuguese', content)` com GIN, `section_path`, `dossier_id`, `tenant_id`). Constraints: `(kind = 'dossier') = (dossier_id IS NOT NULL)`; `kind = 'dossier' OR tenant_id IS NOT NULL`; `kind <> 'deliverable' OR run_id IS NOT NULL`; um entregável por run (`uq_orch_document_deliverable_run`); chunk sem dossiê tem tenant. Migration `v4_0010_knowledge_corpus`.
>
> **Escopo.** `KnowledgeScope(tenant_id, dossier_ids, only_documents, tenant_corpus)`. SQL: `(dossier_id IS NULL AND tenant_id = :t) OR dossier_id = ANY(:visíveis)`; `only_documents` só estreita; `tenant_corpus=False` tira o ramo do tenant.
>
> **Lente.** `PhaseService._knowledge_search` → `KnowledgeBase.search` (`knowledge_bridge.py`) → `KnowledgeFacade.search_spaced(query, tenant_id=run.tenant_id, session_attachment_ids=input.attachments, shared_dossier_slugs=squad_dossier_slugs(plan), top_k)`. Dossiês visíveis = `visible_ids`: `archived_at IS NULL AND (tenant_id = :t OR (tenant_id IS NULL AND slug IN :slugs_do_squad))`. Ferramenta em `toolbox.py` (`KNOWLEDGE_TOOL`, `ToolBudget.knowledge_searches`); a busca sozinha não força a primeira rodada.
>
> **Entregável.** `PhaseService.finish` → `_index_session` → `index_session` com `session_knowledge_text` e título `Entregável · <squad> · <desafio…>`. Chat: `SessionDeliverableKnowledge.passages` com `only_documents=(documento do run,)`; log `session_chat_context` com `mode` e `reason`.
>
> **Rota de diagnóstico.** `POST /squad/v1/rag/search` exige `space` (`attachments` com `attachment_ids`, ou `deliverable` com `session_id`); sem `space` → 422. Não há espaço `dossier` nessa rota; para dossiê use `POST /api/v1/dossiers/{id}/search`.
>
> **Envs.** `KNOWLEDGE_TOP_K` 6, `KNOWLEDGE_SEARCHES_PER_LENS` 3 (0 desliga a ferramenta), `SEARCH_PROVIDER=cohere`, `COHERE_EMBED_MODEL`, `COHERE_RERANK_MODEL`, `EMBEDDING_DIMENSIONS`.
>
> **Armadilhas**
> - Os títulos dos trechos de dossiê são o `filename`; a ferramenta devolve `[fonte: dossiê · arquivo.md]`, mas a régua do entregável só confere `[fonte: arquivo.md]` contra o que foi **aberto**. Pelo código, um documento achado pela busca e citado como `[fonte: arquivo.md]` cai como "fonte citada mas não injetada" (não verificado em sessão real).
> - O embedding da consulta é gerado duas vezes quando os dois espaços têm conteúdo.
