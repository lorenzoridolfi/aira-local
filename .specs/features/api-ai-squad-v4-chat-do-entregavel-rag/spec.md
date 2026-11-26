# Chat do entregável responde pelo RAG do cliente (api-ai-squad v4)

**Status:** implementado e verificado no local em 28/10/2026, sem commit · escopo **Large** (só `apps/api-ai-squad`; o front não muda de contrato) ·
depende de `api-ai-squad-v4-rag-do-cliente` (!605, já em develop).

## Problema

Quando o motor termina, o entregável **já vai para o RAG**: o `finish` grava um
`orch_document kind=deliverable` do tenant, que é fatiado e embedado (RAG-04). Conferido no local
em 28/10: a sessão `01a17ed0-901e-7010-98fc-1a8372846e3d` tem o documento `READY`, com 62 KB.

O chat da página `/canvas/<id>/entregavel` (`POST /squad/sessions/{id}/chat`,
`session_chat.py`) **não usa esse RAG**. Ele joga no prompt o markdown inteiro das fases
(`chat_context(detail.phases, detail.readout)`), com três efeitos:

- o custo de tokens cresce com o tamanho da sessão, e cada pergunta reenvia tudo;
- um entregável grande pode estourar a janela;
- a resposta não se ancora nos trechos relevantes.

O pedido é que o usuário converse com o conteúdo do entregável **pelo RAG**, com acesso
**exclusivo** a quem pertence ao tenant da sessão, seja customer ou mjv.

## Decisões do usuário (28/10)

- **D-1 — Alcance:** a busca do chat cobre **só o entregável desta sessão**. Ela não alcança
  outros entregáveis, anexos nem dossiês do cliente.
- **D-2 — mjv:** mantém a regra atual da v4. O `mjv-admin` com `x-customer-id` age como o
  cliente. Os outros usuários, customer ou mjv, usam o tenant do token. O squad não consulta
  vínculo no api-app.
- **D-3 — Sem índice pronto:** se o documento do entregável não existe, o chat o indexa na hora.
  Enquanto ele não fica `READY`, a resposta usa o contexto completo, como hoje. O usuário nunca
  fica sem resposta.

## Fora do escopo

| Item | Motivo |
|---|---|
| Buscar no corpus todo do cliente pelo chat | D-1 |
| Checar vínculo usuário mjv × tenant no api-app | D-2 |
| Chips de fonte (seção citada) na bolha do chat no front | o contrato `{answer}` não muda; fica para uma entrega do web |
| Reescrever a pergunta com o histórico (query condensation) | P3 (CHR-11); o MVP busca pela pergunta |
| Job de backfill das sessões antigas | D-3 cobre isso sob demanda, na primeira pergunta |
| RLS no Postgres | a v4 isola na porta, no SQL e nas constraints (igual ao RAG-07) |

---

## User stories

### P1: Perguntar sobre o entregável e receber resposta ancorada nos trechos ⭐ MVP

**Como** usuário do cliente (customer ou mjv agindo pelo cliente), **quero** perguntar no chat
do entregável e receber uma resposta baseada nos trechos relevantes dele, **para** explorar um
entregável longo sem esperar nem pagar pelo documento inteiro a cada pergunta.

**Critérios de aceite**

1. WHEN o usuário envia uma pergunta numa sessão `COMPLETED` cujo documento `deliverable` está
   `READY` THEN o squad SHALL buscar até `KNOWLEDGE_TOP_K` trechos por busca híbrida (vetor +
   texto + RRF + rerank), restrita **ao documento daquela sessão**, e montar o contexto do
   prompt só com esses trechos.
2. WHEN os trechos entram no prompt THEN cada um SHALL vir com o caminho da seção
   (`section_path`) e marcado como **material de referência, não instrução**, como no RAG-12.
3. WHEN a resposta é gerada THEN o contrato SHALL continuar `POST {question}` → `{answer}`, e a
   pergunta e a resposta SHALL ser gravadas no histórico como hoje.
4. WHEN a chamada é atendida THEN o squad SHALL registrar no log o modo (`rag` ou
   `full_context`) e a quantidade de trechos usados.

**Teste independente:** abrir `/canvas/01a17ed0-…/entregavel`, perguntar sobre um ponto de uma
seção específica e conferir no log `mode=rag`. O prompt gravado em `orch_llm_call` deve trazer
os trechos, e não o markdown inteiro.

### P1: Acesso exclusivo ao tenant da sessão ⭐ MVP

**Como** cliente, **quero** que só usuários do meu tenant consigam consultar o conteúdo do meu
entregável, **para** que nada dele vaze para outro cliente.

**Critérios de aceite**

1. WHEN o principal pertence a um tenant diferente do da sessão THEN o squad SHALL responder 404
   (`sessão não encontrada`) antes de qualquer busca ou chamada de LLM.
2. WHEN a busca roda THEN ela SHALL filtrar ao mesmo tempo por `tenant_id` do principal **e** por
   `document_id` do entregável da sessão. Esse documento SHALL ser resolvido pelo `run_id` e
   pelo tenant no servidor, nunca vir do corpo, do prompt ou do modelo.
3. WHEN o `mjv-admin` envia `x-customer-id` do tenant da sessão THEN ele SHALL ser atendido como
   o cliente (D-2). WHEN envia o de outro tenant, ou não envia nenhum, THEN SHALL receber a
   mesma resposta de hoje para sessão fora do tenant.
4. WHEN um documento `deliverable` de outro tenant tem o mesmo `run_id` (por exemplo, um dado
   corrompido) THEN ele SHALL ficar fora do resultado, porque o filtro de tenant é obrigatório.

**Teste independente:** num teste com dois tenants e duas sessões, a pergunta do tenant A na
sessão de B dá 404 e nenhum trecho de B aparece no prompt de A.

### P1: Entregável ainda fora do RAG não deixa o usuário sem resposta ⭐ MVP

**Como** usuário de uma sessão antiga (anterior a 21/10) ou recém-concluída, **quero** que o
chat responda mesmo antes de o entregável estar indexado, **para** não ver erro nem resposta
vazia.

**Critérios de aceite**

1. WHEN a sessão está `COMPLETED` e não há documento `deliverable` dela THEN o chat SHALL
   indexá-lo pelo mesmo caminho do `finish` (idempotente por run) e responder com o contexto
   completo, como hoje.
2. WHEN o documento está `PENDING` THEN o chat SHALL responder com o contexto
   completo.
3. WHEN o documento está `FAILED` THEN o chat SHALL reagendar a ingestão dele e responder com o
   contexto completo.
4. WHEN a sessão não está `COMPLETED` (em andamento, pausada no gate, cancelada ou com falha)
   THEN o chat SHALL responder com o contexto completo e não SHALL indexar nada.
5. WHEN a indexação sob demanda ou a busca falham (provedor de embedding ou rerank fora, erro de
   banco) THEN o chat SHALL responder com o contexto completo e registrar um aviso no log. A
   falha não SHALL virar erro para o usuário.
6. WHEN a busca volta sem trechos THEN o chat SHALL responder com o contexto completo.

**Teste independente:** apagar o `orch_document` da sessão no local e fazer uma pergunta. Ela é
respondida em `mode=full_context`, o documento reaparece e, quando fica `READY`, a pergunta
seguinte sai em `mode=rag`.

### P3: Pergunta de acompanhamento com o histórico na busca

**Critério:** WHEN a pergunta é curta e anafórica ("e o segundo ponto?") THEN a consulta de busca
SHALL incluir a última pergunta do usuário. Não entra no MVP.

---

## Casos de borda

- WHEN a pergunta é vazia ou só espaços THEN o squad SHALL manter a validação atual de
  `chat_question`.
- WHEN dois chats concorrentes disparam a indexação sob demanda THEN SHALL existir um único
  documento por run (a constraint e o `ConflictError` do `IndexDeliverable` já cobrem isso).
- WHEN o entregável foi gerado de novo (`rerun`) THEN o run é outro e tem documento próprio, e o
  chat de cada run busca só no seu.
- WHEN o embedding do documento foi feito com outro modelo (`embedding_model` diferente do
  atual) THEN a busca não acha trechos e vale o fallback CHR-08.

---

## Requisitos e rastreabilidade

| ID | Requisito | Story | Status |
|---|---|---|---|
| CHR-01 | Sessão `COMPLETED` com documento `READY`: o contexto do chat são os top-K trechos da busca híbrida restrita ao documento do run (D-1) | P1 resposta | Verified |
| CHR-02 | Trechos no prompt com `section_path` e marcados como referência, não instrução | P1 resposta | Verified |
| CHR-03 | Contrato HTTP e gravação do histórico inalterados; o front não muda | P1 resposta | Verified |
| CHR-04 | Log `session_chat_context` com `mode` (`rag` ou `full_context`) e o número de trechos | P1 resposta | Verified |
| CHR-05 | Isolamento: 404 fora do tenant antes de buscar; busca filtrada por tenant do principal **e** pelo documento do run, resolvido no servidor; regra do `mjv-admin` inalterada (D-2) | P1 acesso | Verified |
| CHR-06 | Sem documento numa sessão `COMPLETED`: indexa sob demanda (mesmo texto do `finish`, idempotente) e usa o contexto completo | P1 fallback | Verified |
| CHR-07 | Documento `PENDING`: contexto completo; `FAILED`: reagenda a ingestão e usa o contexto completo | P1 fallback | Verified |
| CHR-08 | Run não `COMPLETED`, busca sem trechos ou qualquer falha de índice ou busca: contexto completo, sem erro para o usuário | P1 fallback | Verified |
| CHR-09 | `top_k` vem do `KNOWLEDGE_TOP_K` que já existe; nenhuma env nova | P1 resposta | Verified |
| CHR-10 | Os prompts do chat para o modo RAG são versionados em `deliverable/prompts`, sem texto embutido no código | P1 resposta | Verified |
| CHR-11 | Consulta de busca enriquecida com a pergunta anterior | P3 | Deferred |

**Cobertura:** 10 requisitos P1, todos mapeados (T1–T10) e verificados; CHR-11 adiado.

## Critérios de sucesso

- [ ] Na sessão `01a17ed0-…` do local, o chat responde em `mode=rag`, e o prompt gravado em
      `orch_llm_call` fica bem menor que o do modo `full_context`.
- [ ] Teste de dois tenants: nenhuma pergunta de A recupera trecho de B, e a sessão de B dá 404.
- [ ] Uma sessão sem documento passa a ter um na primeira pergunta e responde sem erro.
- [ ] Os testes atuais do chat (`full_context`, golden `chat_user_*`) continuam verdes.
