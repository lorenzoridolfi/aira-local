# Fix Workspace Cascade Delete — Specification

## Problem Statement

Ao excluir um workspace, o sistema não limpa corretamente os recursos associados. O `DeleteWorkspaceUseCase` faz apenas `prisma.workspace.deleteMany()`, causando:

1. **Chat sessions bloqueiam a exclusão** — FK `chat_sessions.workspace_id` usa `ON DELETE RESTRICT`, resultando em erro de constraint não tratado
2. **Arquivos S3 ficam órfãos** — registros de `documents` são removidos via CASCADE no banco, mas os objetos no S3 nunca são deletados
3. **Embeddings vetoriais ficam órfãos** — a tabela `vector_store` mantém embeddings de documentos que não existem mais
4. **Nenhum evento é publicado** — consumidores downstream não são notificados da exclusão

## Goals

- [ ] Exclusão de workspace remove todas as sessões de chat e mensagens
- [ ] Exclusão de workspace remove todos os objetos S3 dos documentos
- [ ] Exclusão de workspace remove todos os embeddings vetoriais
- [ ] Exclusão de workspace funciona sem erro de FK constraint

## Out of Scope

| Feature | Reason |
|---------|--------|
| Soft-delete de workspace | Escopo separado — feature de "lixeira" futura |
| UI de confirmação | Já existe no frontend |
| Exclusão de workspace em batch | Não há requisito atual |
| Rollback em caso de falha parcial | Complexidade desproporcional — falhas parciais deixam órfãos que podem ser limpos via job futuro |

---

## User Stories

### P1: Exclusão completa de workspace com sessões de chat ⭐ MVP

**User Story**: Como admin de cliente, quero excluir um workspace e ter todas as sessões de chat e mensagens removidas automaticamente, para que não fique lixo no banco.

**Why P1**: Hoje a exclusão falha completamente quando há sessões — o usuário vê erro 500.

**Acceptance Criteria**:

1. WHEN admin exclui workspace com sessões de chat THEN sistema SHALL deletar todas as mensagens de todas as sessões do workspace
2. WHEN admin exclui workspace com sessões de chat THEN sistema SHALL deletar todas as sessões do workspace
3. WHEN admin exclui workspace sem sessões THEN sistema SHALL deletar o workspace normalmente (sem erro)
4. WHEN exclusão é executada THEN sistema SHALL retornar HTTP 204 (sem erro de FK constraint)

**Independent Test**: Criar workspace com 2 sessões (cada uma com mensagens), excluir via API, verificar que workspace, sessões e mensagens não existem mais no banco.

---

### P1: Exclusão de objetos S3 dos documentos ⭐ MVP

**User Story**: Como operador da plataforma, quero que ao excluir um workspace todos os arquivos armazenados no S3 sejam removidos, para que não haja custo de storage com objetos órfãos.

**Why P1**: Hoje os arquivos ficam permanentemente no S3, acumulando custo sem possibilidade de acesso.

**Acceptance Criteria**:

1. WHEN workspace é excluído THEN sistema SHALL deletar do S3 todos os objetos referenciados pelos documentos do workspace
2. WHEN documento não possui s3Key (raro, mas possível em estado parcial) THEN sistema SHALL ignorar o documento e continuar a exclusão
3. WHEN falha na exclusão de um objeto S3 THEN sistema SHALL logar o erro e continuar com os demais (best-effort)

**Independent Test**: Upload de 2 documentos no workspace, excluir workspace, verificar que os objetos S3 não existem mais (via AWS SDK ou console).

---

### P1: Exclusão de embeddings vetoriais ⭐ MVP

**User Story**: Como operador da plataforma, quero que ao excluir um workspace todos os embeddings na vector store sejam removidos, para manter o vector store limpo e evitar resultados de busca fantasma.

**Why P1**: Embeddings órfãos podem aparecer em buscas RAG de outros workspaces do mesmo tenant.

**Acceptance Criteria**:

1. WHEN workspace é excluído THEN sistema SHALL deletar todos os embeddings da `vector_store` associados ao `workspace_id`
2. WHEN workspace não possui documentos indexados THEN sistema SHALL prosseguir sem erro

**Independent Test**: Indexar documento, verificar embeddings existem, excluir workspace, verificar embeddings foram removidos.

---

### P1: Exclusão de uploads e upload_parts órfãos ⭐ MVP

**User Story**: Como operador da plataforma, quero que ao excluir um workspace todos os registros de `uploads` e `upload_parts` associados sejam removidos, para que não fiquem linhas órfãs no banco.

**Why P1**: A tabela `uploads` tem `workspace_id` mas SEM FK/relation para workspace no Prisma — não há cascade automático. Upload_parts cascadeiam de upload, mas como upload não é removido, tudo fica órfão.

**Acceptance Criteria**:

1. WHEN workspace é excluído THEN sistema SHALL deletar todos os registros de `uploads` com `workspace_id` do workspace
2. WHEN uploads são deletados THEN `upload_parts` associados SHALL ser removidos via cascade do banco (FK existente)

**Independent Test**: Criar workspace com upload (status COMPLETED) + parts, excluir workspace, verificar que upload e parts não existem mais.

---

## Edge Cases

- WHEN workspace tem 0 documentos e 0 sessões THEN sistema SHALL excluir normalmente (sem erro)
- WHEN workspace tem documentos com `indexingStatus = PROCESSING` THEN sistema SHALL excluir mesmo assim (não esperar pipeline)
- WHEN workspace tem muitos documentos (>100) THEN sistema SHALL processar em lotes para não estourar memória
- WHEN chamada S3 falha (timeout, 5xx) para um objeto THEN sistema SHALL logar erro, continuar com próximo objeto, e completar exclusão do workspace
- WHEN a exclusão do workspace falha no banco (após limpar S3/vectors) THEN sistema SHALL não tentar rollback de S3 (aceita inconsistência temporária, favorecendo disponibilidade)

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| WSDEL-01 | P1: Exclusão sessões de chat | Design | Pending |
| WSDEL-02 | P1: Exclusão objetos S3 | Design | Pending |
| WSDEL-03 | P1: Exclusão embeddings vetoriais | Design | Pending |
| WSDEL-05 | Edge: Lote para muitos documentos | Design | Pending |
| WSDEL-06 | Edge: Best-effort S3 | Design | Pending |
| WSDEL-07 | P1: Exclusão uploads e upload_parts | Design | Pending |

**Coverage:** 6 total, 0 mapped to tasks, 6 unmapped

---

## Success Criteria

- [ ] Excluir workspace com sessões retorna 204 (não 500)
- [ ] Após exclusão, zero registros em `chat_sessions` e `chat_messages` para o workspace
- [ ] Após exclusão, zero objetos S3 para documentos do workspace
- [ ] Após exclusão, zero linhas na `vector_store` com o `workspace_id`
- [ ] Após exclusão, zero registros em `uploads` e `upload_parts` para o workspace
- [ ] Teste de integração cobrindo fluxo completo (workspace com docs + sessões + uploads)

---

## Technical Notes (from investigation)

**Código atual:**
- `DeleteWorkspaceUseCase` → `prisma.workspace.deleteMany({ where: { id, tenantId } })`
- `ChatSession` FK: `ON DELETE RESTRICT` (bloqueia exclusão)
- `Document` FK: `ON DELETE CASCADE` (remove linhas, mas não S3/vectors)
- `ChatMessage` FK para `ChatSession`: `ON DELETE CASCADE`

**Recursos existentes reutilizáveis:**
- `StoragePort.deleteObject({ bucket, key })` — deleta 1 objeto S3
- `VectorsPort.deleteByAsset(tenantId, assetId)` — deleta embeddings por documento
- `vector_store` tabela tem coluna `workspace_id` — permite DELETE direto por workspace
- `ChatService.deleteSession()` — deleta 1 sessão (com cascade para messages)

**Abordagem recomendada:**
1. Novo método `VectorsPort.deleteByWorkspace(tenantId, workspaceId)` — single SQL query
2. Buscar documentos do workspace, deletar S3 em batch (loop com best-effort)
3. Deletar sessões via Prisma `deleteMany` (messages cascadeiam automaticamente)
4. Deletar workspace (documents cascadeiam via DB)
5. Opcionalmente: migração para alterar FK de `chat_sessions` para `ON DELETE CASCADE` (simplifica, mas acopla ao DB)
