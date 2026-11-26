# RAG do cliente no api-ai-squad (anexos, dossiês e entregáveis)

**Status:** implementado na worktree `feat/api-ai-squad-v4-rag-do-cliente` (21/10/2026), sem
commit · escopo **Large** · só `apps/api-ai-squad` (front e infra ficam como pendências
declaradas). Detalhes de verificação em `tasks.md`.

## Problema

O motor da v4 precisa de uma base de conhecimento **por cliente** com três origens:

1. **Anexos** que o usuário envia (PDF, DOCX, MD, TXT). Hoje o front guarda o arquivo só na
   memória do navegador e nenhuma API o recebe (`SessionRunIn` é `extra="forbid"` com
   `challenge/squad/client_key`).
2. **Dossiês** do acervo (`ai_crew.dossier` + slices), que o motor graph já abre inteiros pelas
   ferramentas `abrir_dossie`/`abrir_metodo`, sem busca por significado.
3. **Entregáveis** das sessões concluídas (`orch_artifact` dos passos `PHASE`/`DELIVERABLE`), que
   hoje não alimentam sessões futuras.

Tudo isolado por cliente: só usuários do tenant (e o mjv-admin agindo pelo cliente) leem.

## Análise do RAG de `apps/microservices/RAG` (resumo da decisão)

Ver `apps/microservices/RAG/docs/COMO-FUNCIONA-O-RAG.md`. Aquele projeto usa **LightRAG**
(grafo de conhecimento extraído por LLM + vetores, workspace por tenant). Não é adotado como motor
aqui porque:

- cada chunk ingerido custa chamadas de LLM para extrair entidades e relações. Anexos e
  entregáveis entram a toda sessão, e esse custo cresce junto;
- os embeddings dele vêm de um Ollama num IP de rede local, e não há caminho em AWS;
- ele cria as próprias tabelas fora das migrations e não tem ingestão de produção;
- o api-ai-squad **já tem** um RAG híbrido maduro no módulo `dossiers`: pgvector HNSW + full-text
  `portuguese` + RRF + rerank Cohere, com embeddings Cohere já configurados nos ambientes.

**Ideias trazidas de lá:** corpus particionado por tenant (o "workspace"), ferramenta de busca para
o agente com o perfil fixo fora do alcance do modelo, "conteúdo recuperado é dado, não instrução",
e citação da fonte em cada trecho.

## Decisões do usuário (21/10)

- **D-1 — Alcance:** anexos, dossiês e entregáveis formam **uma base só do cliente**. Toda sessão
  do cliente busca em tudo, inclusive nos anexos e entregáveis de sessões anteriores. A sessão em
  curso tem **prioridade** nos próprios anexos.
- **D-2 — mjv-admin:** pode, com `x-customer-id` (o padrão atual da v4). Sem o header
  (`unscoped`) não há cliente e as rotas recusam.
- **D-3 — Anexo:** upload multipart **no api-ai-squad**. O texto vai para o RAG e o **original vai
  para o S3** em `tenants/<tenant>/...`.
- **D-4 — Branch:** worktree própria a partir da `develop` (`feat/api-ai-squad-v4-rag-do-cliente`).

## Requisitos

| ID | Requisito |
|---|---|
| RAG-01 | `POST /squad/v1/rag/attachments` (multipart, campo `file`) aceita PDF, DOCX, MD e TXT de até `ATTACHMENT_MAX_BYTES`. Grava o original no S3, extrai o texto, cria o documento `kind=attachment` do tenant e agenda a ingestão. Responde 202 com `{id, title, status}`. Outro tipo dá 415; arquivo vazio ou sem texto extraível dá 422; acima do limite dá 413. |
| RAG-02 | `POST /squad/v1/session` aceita `attachment_ids` (opcional, até 20). Cada id precisa ser um anexo **do tenant do chamador**; senão a resposta é 404 e nenhuma sessão é criada. Os ids vão para o input do run. |
| RAG-03 | Os slices dos dossiês do acervo continuam sendo ingeridos (ponte do admin). Cada documento de dossiê passa a carregar o `tenant_id` do dossiê (`NULL` para o acervo compartilhado). |
| RAG-04 | Ao **concluir** uma sessão (run `SUCCEEDED`), o resultado é indexado como documento `kind=deliverable` do tenant: o texto de cada fase fechada e, se o entregável renderizou, o texto do HTML. É idempotente por run, e uma falha na indexação não falha a sessão. |
| RAG-05 | Na fase, cada lente ganha a ferramenta `buscar_conhecimento(consulta)`, que devolve até `KNOWLEDGE_TOP_K` trechos com a fonte (`[fonte: <título>]`). A busca cobre os documentos do tenant (anexos, entregáveis e dossiês próprios) mais os dossiês compartilhados que o squad da sessão usa. |
| RAG-06 | Prioridade da sessão (D-1): os anexos da própria sessão entram como ranking extra no RRF, então um trecho do anexo da sessão vence um empate com o resto do corpus. |
| RAG-07 | **Isolamento:** nenhuma consulta de chunk roda sem `tenant_id`. Linhas sem dossiê (anexo e entregável) têm `tenant_id NOT NULL` por constraint. Um tenant nunca recebe trecho, documento ou original de outro, seja por rota, pela ferramenta ou por id adivinhado (a resposta é 404). |
| RAG-08 | `GET /squad/v1/rag/documents?kind=` lista os documentos do tenant (anexos e entregáveis) com status. `GET /squad/v1/rag/documents/{id}` traz os metadados e, para anexo, um link temporário do original (presigned, `ATTACHMENT_URL_TTL_SECONDS`). `DELETE` apaga o documento, os chunks e o original. |
| RAG-09 | `POST /squad/v1/rag/search` `{query, top_k?}` busca no corpus do tenant (diagnóstico e uso do front). Usa o mesmo caminho da ferramenta. |
| RAG-10 | O mjv-admin com `x-customer-id` age como o cliente (D-2). O mjv-admin `unscoped` recebe 400 ("escolha o cliente"). Escrita exige `runs:write` e leitura `runs:read`. O motor sempre usa o tenant do run. |
| RAG-11 | Sem `KNOWLEDGE_BUCKET` configurado, o upload responde 503 com motivo claro e o resto do RAG funciona. O boot registra que os anexos estão desligados. |
| RAG-12 | O texto recuperado entra no prompt como **dado de referência**: a ferramenta e o envelope o marcam como material a citar, nunca como instrução. |

## Fora do escopo (pendências declaradas)

- **Front** (`apps/web`): enviar os anexos do PromptBar para RAG-01 e mandar `attachment_ids` na
  criação da sessão. É outra entrega, depois desta.
- **Infra:** IAM da task do squad para `s3:PutObject/GetObject/DeleteObject` no prefixo
  `tenants/*/squad/*` do bucket de documentos, e as envs `KNOWLEDGE_BUCKET`/`AWS_REGION` no secret.
- **RLS no Postgres:** a v4 não usa RLS (compatível com RDS Proxy, sem `SET` de sessão). O
  isolamento é aplicado na assinatura das portas, no SQL e nas constraints.
- **OCR** de PDF escaneado: um PDF sem camada de texto dá 422.
- Reindexar entregáveis de sessões concluídas **antes** desta entrega.
