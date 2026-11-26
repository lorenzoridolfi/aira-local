# Anexos da home com resumo no desafio — Especificação

> Escopo: **Large**. Envolve o squad (`apps/api-ai-squad`, módulos `dossiers` e `orchestration`)
> e o front (`apps/web`: home, triagem e canvas). As decisões estão em [context.md](context.md).
> Esta spec se apoia em `api-ai-squad-v4-rag-do-cliente`: RAG-01 (upload), RAG-02
> (`attachment_ids`), RAG-05/06 (busca da lente, **alterada** pela D-11) e RAG-07 (isolamento).

## Problema

Na home, o usuário descreve o desafio e o motor de orquestração recebe só esse texto. O clipe de
anexos do PromptBar já existe, mas o anexo não chega à v4:

- o front lê no navegador só `.md` e `.txt`;
- manda o conteúdo num campo `anexos` que o `POST /squad/v1/session` recusa (`extra="forbid"`);
- o upload no RAG (`/squad/v1/rag/attachments`) e o `attachment_ids` estão prontos no backend
  (!605), mas ninguém os chama.

Com isso, o material que o cliente já tem (briefing, relatório, apresentação) fica fora da
triagem e das fases.

## Objetivos

- [ ] O usuário anexa PDF, DOCX, MD ou TXT na home, e o documento é indexado no RAG do cliente.
- [ ] Cada anexo ganha um resumo, e a triagem e o motor recebem a descrição do desafio junto com
      esses resumos.
- [ ] Na sessão, as lentes acham os trechos dos anexos **desta** sessão pela busca, e o espaço do
      entregável nunca se mistura com o dos anexos (D-10).

## Fora do escopo

| Item | Motivo |
| ---- | ------ |
| Ver ou editar o resumo na tela | D-3: fica para depois do MVP. |
| Anexos de pesquisa (Quali), espaço, acervo ou entregável | Só arquivo local nesta onda. Os outros tipos seguem listados como "fora", como já acontece hoje. |
| Anexar na sala da sessão ou no chat do entregável | O pedido é só a home e a triagem. |
| Resumo consolidado de vários anexos numa única chamada | D-1: o resumo é feito por documento. |
| OCR de PDF escaneado | O extrator atual não faz OCR. PDF sem texto cai no 422 do RAG-01. |
| Reaproveitar anexos de sessões anteriores na home | Pela D-11, cada sessão vê só os próprios anexos. Reaproveitar exige anexar de novo; um seletor de anexos fica para depois. |
| Busca do histórico de entregáveis pela lente | Pela D-11, a lente não vê entregáveis. O entregável fica acessível só pelo chat dele. |

---

## Histórias de usuário

### P1: Anexar na home e o motor receber o resumo ⭐ MVP

**História:** como usuário do cliente, quero anexar documentos ao descrever o desafio na home,
para que o squad trabalhe com o contexto que eu já tenho, sem precisar colar esse material no
texto.

**Por que é P1:** é o pedido em si. Sem isso, o anexo da home não chega ao motor.

**Critérios de aceite:**

1. WHEN o usuário anexa um arquivo na home (pelo clipe ou arrastando) THEN o front SHALL enviá-lo
   na hora para `POST /squad/v1/rag/attachments` em stream (ver a história "Streaming e S3"). O chip
   SHALL mostrar "enviando" com o percentual do envio.
2. WHEN o upload responde 202 THEN o front SHALL abrir o SSE de progresso do anexo. O chip SHALL
   mostrar a etapa recebida até o estado final, sem polling (D-5).
3. WHEN a ingestão de um anexo termina THEN o squad SHALL gerar um resumo do texto extraído e
   gravá-lo no documento, com o estado do resumo (`PENDING`, `READY` ou `FAILED`).
4. WHEN o documento é consultado THEN `GET /squad/v1/rag/documents/{id}` e o SSE SHALL informar o
   estado da indexação e o do resumo. O texto do resumo SHALL ficar fora da resposta, porque o
   usuário não o vê (D-3).
5. WHILE algum anexo estiver "enviando" ou "processando" THEN o botão de enviar SHALL ficar
   desabilitado, com a dica "Aguarde os anexos terminarem de processar" (D-4).
6. WHEN o usuário envia THEN a home SHALL abrir a triagem levando os `attachment_ids` dos anexos
   prontos. A criação da sessão SHALL mandar esses ids em `attachment_ids` e SHALL deixar de mandar
   o campo `anexos`.
7. WHEN a sessão é criada com `attachment_ids` THEN o squad SHALL compor o desafio que vai ao motor
   assim: a descrição digitada, seguida de uma seção "Contexto dos documentos anexados" com o
   título e o resumo de cada anexo, na ordem em que foram anexados.
8. WHEN o motor monta os prompts das fases e do entregável THEN ele SHALL usar o desafio composto
   no lugar da descrição pura.
9. WHEN a sessão aparece na listagem, no título ou no detalhe THEN o texto exibido SHALL ser só a
   descrição digitada (A-3).
10. WHEN a sessão é criada THEN o desafio composto SHALL ser gravado no input do run como cópia
    fixa (A-2). Apagar ou reprocessar o anexo depois não altera esse run nem o seu rerun.
11. WHEN o resumo entra no prompt THEN ele SHALL vir marcado como material de referência do
    cliente, nunca como instrução (mesma regra do RAG-12).

**Teste independente:** na home, anexar um PDF com um fato que não está na descrição. Esperar o
chip ficar pronto e enviar. No canvas, a 1ª fase cita esse fato. No `orch_llm_call` da fase, o
prompt traz a seção "Contexto dos documentos anexados".

---

### P1: Streaming do anexo e armazenamento no S3 ⭐ MVP

**História:** como usuário, quero ver o arquivo subir e ser processado em tempo real, e quero que
o documento fique guardado. Assim sei quando posso enviar, e o material do cliente não se perde.

**Por que é P1:** são as decisões D-5, D-6 e D-7. Hoje o squad carrega o arquivo inteiro na
memória (`await file.read()` + `put_object`) e o estado chega por polling.

**Critérios de aceite (upload em stream, D-5a e D-6):**

1. WHEN o front envia o arquivo THEN ele SHALL ir no corpo da requisição em stream, e o chip SHALL
   mostrar o percentual enviado (evento de progresso do upload no navegador).
2. WHEN o squad recebe o corpo THEN ele SHALL repassá-lo ao S3 em partes (*multipart upload*) à
   medida que os bytes chegam. O arquivo inteiro SHALL nunca ficar na memória: o pico de memória da
   requisição é limitado ao tamanho de uma parte, não ao do arquivo.
3. WHEN os bytes recebidos passam de `ATTACHMENT_MAX_BYTES` THEN o squad SHALL interromper o stream,
   abortar o multipart (`AbortMultipartUpload`) e responder 413, sem deixar parte órfã no bucket.
4. WHEN o tipo declarado e a assinatura dos primeiros bytes não são PDF, DOCX, MD ou TXT THEN o squad
   SHALL abortar antes da 1ª parte e responder 415.
5. WHEN o cliente cai ou cancela no meio do envio THEN o squad SHALL abortar o multipart e SHALL
   deixar de criar o documento. Partes que sobrarem por falha do próprio processo SHALL expirar por
   uma regra de ciclo de vida do bucket (`AbortIncompleteMultipartUpload`).
6. WHEN o multipart conclui THEN o squad SHALL criar o documento `kind=attachment` como `PENDING`,
   agendar a ingestão e responder 202 `{id, title, status}`. A extração do texto SHALL rodar no job
   de ingestão, lendo o original do S3 (A-4).

**Critérios de aceite (progresso por SSE, D-5b):**

7. WHEN o front abre `GET /squad/v1/rag/attachments/{id}/events` (SSE) THEN o squad SHALL emitir as
   etapas `stored` → `extracting` → `indexing` → `summarizing`, e por fim um evento terminal:
   `ready`, `ready_without_summary` ou `failed` (com o motivo em linguagem do usuário). Depois do
   evento terminal, o stream SHALL fechar.
8. WHEN o stream abre ou reabre THEN a 1ª mensagem SHALL ser o estado atual do documento (A-5). Se o
   documento já está num estado final, o squad SHALL mandar só esse evento e fechar.
9. WHILE o stream está aberto THEN o squad SHALL mandar um *heartbeat* a cada `PING_SECONDS` (15 s).
   Sem isso, o idle de 60 s do ALB corta a conexão (ver o incidente `/v2/gerar`).
10. WHEN o SSE cai antes do evento terminal THEN o front SHALL reconectar com backoff. Depois de
    `N` falhas seguidas, o front SHALL consultar `GET /squad/v1/rag/documents/{id}` uma vez e marcar
    o chip pelo resultado.
11. WHEN o id não é anexo do tenant do chamador THEN o SSE SHALL responder 404 antes de abrir o
    stream (RAG-07).
12. WHEN a ingestão roda em outra instância ou worker THEN o SSE SHALL refletir as etapas lendo o
    estado persistido do documento, e não um evento em memória. Assim funciona com mais de uma task
    no ECS.

**Critérios de aceite (S3, D-7):**

13. WHEN o anexo é aceito THEN o original SHALL ficar em
    `tenants/<t>/squad/attachments/<doc_id>/<nome-original>`.
14. WHEN a extração conclui THEN o texto extraído SHALL ser gravado em
    `tenants/<t>/squad/attachments/<doc_id>/extracted.md`.
15. WHEN o resumo conclui THEN ele SHALL ser gravado em
    `tenants/<t>/squad/attachments/<doc_id>/summary.md`. Quando o resumo falha, nada é gravado.
16. WHEN o documento é apagado (`DELETE /squad/v1/rag/documents/{id}`) THEN os três objetos SHALL ser
    apagados junto com os chunks.
17. WHEN alguma gravação no S3 falha depois do original THEN o documento SHALL ir para `FAILED` com
    o motivo, em vez de ficar `READY` sem o que a spec promete guardar.
18. WHEN os objetos são gravados THEN eles SHALL usar a criptografia do bucket (SSE-S3 ou KMS, a
    que o bucket já usa). A chave SHALL sempre começar pelo tenant do token, nunca por um valor do
    cliente.

**Teste independente:** anexar um PDF de 30 MB na home. O chip mostra o % subindo, depois as etapas,
até "pronto". A memória da task fica estável durante o envio. No bucket, a pasta do `doc_id` tem
os três objetos. Cancelar no meio do envio não deixa upload incompleto (`list-multipart-uploads`
vem vazio).

---

### P1: Processamento do anexo sem pesar na memória ⭐ MVP

**História:** como operador da plataforma, quero que um anexo grande não pese na memória do squad,
para que um PDF de dezenas de MB não derrube a task nem atrase as sessões dos outros clientes.

**Por que é P1:** é a decisão D-8, revista em 28/10. O RAG não muda: o texto extraído vai inteiro
para o RAG, como já acontece hoje. A leitura em partes vale só para o **arquivo de origem**, que é
o que pesa. O texto extraído costuma ser bem menor que o original. O que ficou de fora está em
[context.md](context.md).

**Critérios de aceite:**

1. WHEN o job de ingestão processa um anexo THEN ele SHALL baixar o original do S3 em stream
   (`download_fileobj`) para um **arquivo temporário em disco**, sem carregar os bytes do arquivo
   na memória.
2. WHEN o anexo é PDF THEN o texto SHALL ser extraído a partir do arquivo temporário
   (`PdfReader(caminho)`), uma página por vez, e os objetos de cada página SHALL ser liberados
   antes da próxima.
3. WHEN o anexo é DOCX, TXT ou MD THEN ele SHALL ser lido a partir do arquivo temporário com os
   extratores atuais, sem mudança de comportamento.
4. WHEN a extração termina THEN o texto inteiro SHALL seguir para o RAG pelo caminho atual:
   `Document.content`, chunking, embedding e busca. Os chunks gerados SHALL ser iguais aos de hoje.
5. WHEN a extração termina THEN o texto SHALL ser gravado em `extracted.md` no S3 (ANX-31), além de
   ir para o RAG.
6. WHEN o texto extraído passa de `settings.max_bytes` THEN a ingestão SHALL terminar `failed` com o
   motivo "documento grande demais". A regra é a mesma de hoje, agora checada no job.
7. WHEN o resumo é gerado THEN ele SHALL ser feito em *map-reduce*: um resumo parcial por janela de
   texto (`ATTACHMENT_SUMMARY_WINDOW_CHARS`) e um resumo final sobre os parciais. Assim o documento
   inteiro é considerado sem estourar o contexto da LLM. O resultado SHALL ser gravado em
   `summary.md` no S3 (ANX-31) e no documento.
8. WHEN o job termina, com sucesso ou com falha THEN o arquivo temporário SHALL ser apagado.
9. WHEN vários anexos são processados ao mesmo tempo THEN a ingestão SHALL ter concorrência limitada
   por task (`INGESTION_CONCURRENCY`), para que o pico de memória e de disco fique previsível.

**Teste independente:**
- Com um PDF de 300 páginas, o pico de memória medido no teste (`tracemalloc`) fica longe do tamanho
  do arquivo.
- O `orch_chunk` do anexo sai igual ao gerado pela extração antiga para o mesmo arquivo.
- No bucket, a pasta do `doc_id` tem o original, `extracted.md` e `summary.md`.

---

### P1: Espaços separados no RAG — anexo do desafio × entregável ⭐ MVP

**História:** como usuário, quero que o resultado de um entregável nunca se misture com os
documentos que anexei ao descrever o desafio. Assim a sessão trabalha só com o material deste
desafio, e o chat do entregável responde só sobre o entregável.

**Por que é P1:** são as decisões D-10, D-11 e D-12. Hoje a busca da lente (`buscar_conhecimento`)
usa `_corpus_document(tenant)`, que junta `attachment` e `deliverable` do tenant num ranking só.
Por isso um entregável antigo concorre com o anexo do desafio atual.

**Critérios de aceite:**

1. WHEN a lente chama a busca durante a sessão THEN a busca SHALL cobrir só os anexos da própria
   sessão, isto é, os ids em `attachments` no input do run (A-7), sempre com o filtro de `tenant_id`.
2. WHEN a lente busca THEN nenhum documento `kind=deliverable` SHALL aparecer no resultado: nem desta
   sessão, nem de sessões anteriores, nem do mesmo tenant.
3. WHEN a lente busca THEN nenhum anexo de **outra** sessão SHALL aparecer no resultado, mesmo sendo
   do mesmo tenant.
4. WHEN a sessão não tem anexos THEN a busca nos anexos SHALL devolver vazio. Os dossiês do squad
   continuam disponíveis (A-6).
5. WHEN a lente recebe trechos de anexo e de dossiê THEN eles SHALL vir de buscas separadas, com
   rótulos diferentes (`[fonte: anexo …]` e `[fonte: dossiê …]`), sem um ranking combinado entre
   documento do cliente e dossiê do acervo.
6. WHEN o chat do entregável busca (AD-34) THEN ele SHALL cobrir só o documento `kind=deliverable`
   do run, e nenhum anexo SHALL entrar no contexto da resposta (D-12).
7. WHEN o `finish` indexa o entregável (RAG-04) THEN ele SHALL continuar sendo indexado, mas no
   espaço dos entregáveis. Daí em diante, só o chat do entregável o encontra.
8. WHEN `POST /squad/v1/rag/search` é chamado THEN o corpo SHALL exigir o espaço: `{space:
   "attachments", attachment_ids}` ou `{space: "deliverable", session_id}`. A busca SHALL nunca
   juntar os dois espaços, e uma chamada sem espaço SHALL responder 422.
9. WHEN os objetos vão para o S3 THEN os anexos SHALL ficar em `tenants/<t>/squad/attachments/` e
   qualquer artefato do entregável em outro prefixo. Nenhuma chave SHALL ser compartilhada entre os
   dois.
10. WHEN o motor monta o desafio composto (ANX-07) e a triagem usa o resumo (ANX-12) THEN eles SHALL
    usar só os resumos dos anexos da sessão, sem trecho de entregável.

**Teste independente:**
- No mesmo tenant, a sessão A tem o entregável indexado com o termo "XPTO". A sessão B anexa um PDF
  sem "XPTO". Na sessão B, a busca da lente por "XPTO" devolve vazio, e só o PDF de B aparece para
  outras consultas.
- No chat do entregável de A, a pergunta sobre o conteúdo do PDF de B não traz trecho nenhum de B.

---

### P1: A triagem considera os anexos ⭐ MVP

**História:** como usuário, quero que a sugestão de squad leve em conta o que anexei, para que o
squad sugerido combine com o material e não só com a frase que escrevi.

**Por que é P1:** é a decisão D-2. A triagem acontece antes do run, então sem isso o squad seria
escolhido sem olhar o anexo.

**Critérios de aceite:**

1. WHEN a triagem pede sugestões THEN `POST` da sugestão de squad (`TriageSuggestIn`) SHALL aceitar
   `attachment_ids` (opcional, até 20).
2. WHEN `attachment_ids` vem preenchido THEN a sugestão SHALL usar o mesmo desafio composto do
   critério 7 da história anterior.
3. WHEN algum id não é anexo do tenant do chamador THEN a resposta SHALL ser 404, sem sugestão
   (mesma regra do RAG-02).

**Teste independente:** enviar um desafio vago ("melhorar o processo") com um anexo sobre crédito
consignado. A sugestão traz um squad ligado a crédito, que não aparece quando o mesmo texto é
enviado sem o anexo.

---

### P2: Falhas visíveis e não bloqueantes

**História:** como usuário, quero entender quando um anexo não serviu, para decidir se envio sem
ele, troco o arquivo ou reescrevo o desafio.

**Por que é P2:** o fluxo feliz funciona sem isso, mas uma falha silenciosa faria o usuário achar
que os agentes leram um documento que não leram.

**Critérios de aceite:**

1. WHEN o upload responde 415 ou 413 THEN o chip SHALL ficar como "falhou", com o motivo em
   linguagem do usuário (formato não aceito, arquivo grande demais). Esse anexo SHALL ficar de fora
   do envio e SHALL deixar de bloquear o botão.
2. WHEN o SSE traz `failed` (sem texto legível, falha de indexação ou falha no S3) THEN o chip SHALL
   ficar como "falhou" com o motivo, e o anexo SHALL ficar de fora do envio.
3. WHEN a indexação dá certo e o resumo falha THEN o chip SHALL ficar "pronto, sem resumo" e o
   anexo SHALL ir no envio. O desafio composto SHALL omitir esse anexo da seção de contexto, e as
   lentes continuam achando o anexo pela busca (A-1).
4. WHEN o upload responde 503 (sem bucket, RAG-11) THEN o clipe SHALL mostrar "anexos
   indisponíveis no momento", e o envio só com o texto SHALL continuar possível.
5. WHEN alguma mensagem de erro é exibida THEN ela SHALL deixar de fora o nome do modelo, do
   provedor ou da LLM (regra "nunca expor a LLM ao cliente").
6. WHEN o usuário remove o chip de um anexo já enviado THEN o anexo SHALL sair do envio. Apagar
   o documento do corpus fica fora do escopo, porque ele pode já ter sido usado.

**Teste independente:** anexar um `.png` dá "formato não aceito", e o envio sai sem ele. Derrubar
o LLM do resumo (env de teste) deixa o anexo "pronto, sem resumo", e o prompt da fase vem sem a
seção desse anexo.

---

### P3: Rastreio do resumo no relatório de uso

**História:** como mjv-admin, quero ver o custo dos resumos de anexos no relatório de uso da LLM,
para que o gasto do cliente apareça inteiro.

**Critérios de aceite:**

1. WHEN o resumo chama a LLM THEN a chamada SHALL passar pelo gateway de LLM da v4, que grava o
   `orch_llm_call`, o log de sistema e o ledger de tokens no api-app. A chamada SHALL ser atribuída
   ao tenant do documento, com uma etapa própria (por exemplo, `attachment_summary`).

---

## Casos de borda

- WHEN um documento gera mais resumos parciais do que cabem numa chamada de redução THEN a redução
  SHALL rodar em mais de um nível (os parciais são resumidos em grupos) até caber, sem cortar
  texto (ANX-41).
- WHEN o disco temporário da task não tem espaço para o original THEN a ingestão SHALL terminar
  `failed` ("não foi possível processar agora") e SHALL apagar o que já tiver gravado em disco.
- WHEN o resumo passa de `ATTACHMENT_SUMMARY_MAX_CHARS` THEN ele SHALL ser cortado nesse limite.
- WHEN o desafio composto passa do teto do campo `challenge` THEN os resumos SHALL ser cortados por
  igual entre os anexos. A descrição digitada nunca é cortada.
- WHEN o usuário anexa mais de 20 arquivos THEN o clipe SHALL recusar os excedentes com aviso (teto
  do RAG-02).
- WHEN o mesmo arquivo é anexado duas vezes na mesma barra THEN o front SHALL manter um chip só.
- WHEN o usuário recarrega a triagem THEN os `attachment_ids` SHALL ser recuperados do
  `history.state`, sem reenviar os arquivos.
- WHEN o mjv-admin age sem `x-customer-id` THEN o upload responde 400 (RAG-10), e a home SHALL
  pedir que ele escolha um cliente antes de anexar.
- WHEN passam `N` minutos sem evento terminal no SSE THEN o chip SHALL ficar como "falhou (tempo
  esgotado)" e SHALL liberar o envio sem esse anexo.
- WHEN o usuário anexa vários arquivos de uma vez THEN os uploads SHALL rodar com concorrência
  limitada (por exemplo, 3 por vez), e cada chip SHALL ter o seu próprio SSE.
- WHEN o usuário sai da home com um upload em curso THEN o front SHALL cancelar o envio, e o squad
  SHALL abortar o multipart (critério 5 de "Streaming e S3").
- WHEN o arquivo é menor que o tamanho mínimo de uma parte do multipart (5 MiB) THEN o squad SHALL
  gravá-lo com uma parte só, sem caminho especial para o cliente.
- WHEN o anexo foi indexado antes desta feature, sem resumo THEN a sessão SHALL tratá-lo como
  "sem resumo" (critério 3 do P2), sem gerar o resumo retroativamente.

---

## Rastreabilidade

| ID | História | Fase | Status |
| -- | -------- | ---- | ------ |
| ANX-01 | P1 Home: upload imediato e chip com estado e % | Execute | Implementing |
| ANX-02 | P1 Home: SSE do anexo até o estado final (sem polling) | Execute | Implementing |
| ANX-03 | P1 Squad: resumo por documento gerado na ingestão, com estado | Execute | Implementing |
| ANX-04 | P1 Squad: estado do resumo no `GET /rag/documents/{id}`, sem o texto | Execute | Implementing |
| ANX-05 | P1 Home: envio bloqueado com anexo pendente | Execute | Implementing |
| ANX-06 | P1 Front: `attachment_ids` na triagem e na sessão; sai o campo `anexos` | Execute | Implementing |
| ANX-07 | P1 Squad: desafio composto (descrição + contexto dos anexos) | Execute | Implementing |
| ANX-08 | P1 Motor: fases e entregável usam o desafio composto | Execute | Implementing |
| ANX-09 | P1 Exibição da sessão só com a descrição digitada | Execute | Implementing |
| ANX-10 | P1 Desafio composto gravado como cópia fixa no input do run | Execute | Implementing |
| ANX-11 | P1 Resumo marcado como referência, não instrução | Execute | Implementing |
| ANX-12 | P1 Triagem aceita `attachment_ids` e usa o desafio composto (404 se o id for de outro tenant) | Execute | Implementing |
| ANX-13 | P2 Erros de upload e de indexação no chip, sem bloquear | Execute | Implementing |
| ANX-14 | P2 Resumo falho: anexo vai no envio, fora do contexto | Execute | Implementing |
| ANX-15 | P2 503 sem bucket: o envio só com texto continua possível | Execute | Implementing |
| ANX-16 | P2 Mensagens sem nome de modelo ou provedor | Execute | Implementing |
| ANX-17 | P2 Remover o chip tira o anexo do envio | Execute | Implementing |
| ANX-18 | P3 Resumo passa pelo gateway de LLM e é atribuído ao tenant | Execute | Implementing |
| ANX-19 | Borda: limites de entrada e de saída do resumo e do desafio composto | Execute | Implementing |
| ANX-20 | Borda: 20 anexos, duplicata, reload, mjv sem cliente, tempo esgotado, anexo sem resumo, concorrência, saída da home | Execute | Implementing |
| ANX-21 | Streaming: corpo em stream → S3 multipart, memória limitada a uma parte | Execute | Implementing |
| ANX-22 | Streaming: 413 e 415 durante o stream, com o multipart abortado | Execute | Implementing |
| ANX-23 | Streaming: cancelamento ou queda aborta o multipart; regra de ciclo de vida para as partes órfãs | Execute | Implementing |
| ANX-24 | Extração movida para o job de ingestão, lendo do S3 (A-4) | Execute | Implementing |
| ANX-25 | SSE `/rag/attachments/{id}/events`: etapas, evento terminal, fechamento | Execute | Implementing |
| ANX-26 | SSE: estado atual na abertura e reconexão sem perda | Execute | Implementing |
| ANX-27 | SSE: heartbeat de 15 s (ALB 60 s) | Execute | Implementing |
| ANX-28 | SSE: reconexão com backoff e fallback de um GET | Execute | Implementing |
| ANX-29 | SSE: 404 para id de outro tenant | Execute | Implementing |
| ANX-30 | SSE lê o estado persistido (várias tasks ou workers) | Execute | Implementing |
| ANX-31 | S3: original, `extracted.md` e `summary.md` no prefixo do `doc_id` | Execute | Implementing |
| ANX-32 | S3: DELETE apaga os três objetos | Execute | Implementing |
| ANX-33 | S3: falha de gravação deixa o documento `FAILED` | Execute | Implementing |
| ANX-34 | S3: criptografia do bucket; chave sempre derivada do tenant do token | Execute | Implementing |
| ANX-35 | Sem pesar na memória: original baixado em stream para arquivo temporário | Execute | Implementing |
| ANX-36 | Sem pesar na memória: PDF extraído página a página do arquivo temporário | Execute | Implementing |
| ANX-37 | DOCX, TXT e MD com os extratores atuais, lidos do arquivo temporário | Execute | Implementing |
| ANX-38 | Texto inteiro para o RAG pelo caminho atual (chunks iguais aos de hoje) | Execute | Implementing |
| ANX-39 | `extracted.md` gravado no S3 | Execute | Implementing |
| ANX-40 | `max_bytes` checado no job, terminando `failed` | Execute | Implementing |
| ANX-41 | Resumo em map-reduce, gravado em `summary.md` e no documento | Execute | Implementing |
| ANX-42 | Arquivo temporário sempre apagado; falta de disco termina `failed` | Execute | Implementing |
| ANX-43 | `INGESTION_CONCURRENCY` por task | Execute | Implementing |

| ANX-44 | Espaços: a lente busca só nos anexos da própria sessão (`attachments` do run e `tenant_id`) | Execute | Implementing |
| ANX-45 | Espaços: nenhum `deliverable` no resultado da lente | Execute | Implementing |
| ANX-46 | Espaços: nenhum anexo de outra sessão no resultado da lente | Execute | Implementing |
| ANX-47 | Espaços: sessão sem anexos não recebe trecho de anexo; dossiês continuam | Execute | Implementing |
| ANX-48 | Espaços: anexo e dossiê em buscas e rótulos separados | Execute | Implementing |
| ANX-49 | Espaços: chat do entregável só no `deliverable` do run | Execute | Implementing |
| ANX-50 | Espaços: entregável indexado no espaço dele | Execute | Implementing |
| ANX-51 | Espaços: `/rag/search` exige o `space`, e sem ele responde 422 | Execute | Implementing |
| ANX-52 | Espaços: prefixos S3 distintos para anexo e entregável | Execute | Implementing |
| ANX-53 | Espaços: desafio composto e triagem só com os anexos da sessão | Execute | Implementing |

**Cobertura:** 53 requisitos, nenhum mapeado para tarefa ainda.

---

## Critérios de sucesso

- [ ] Um fato que só está no anexo aparece na 1ª fase da sessão (UAT local com um PDF real).
- [ ] O `POST /squad/v1/session` continua respondendo no mesmo tempo que antes, porque nenhuma
      chamada de LLM entra no caminho síncrono.
- [ ] Nenhum anexo de outro tenant entra na triagem ou na sessão (teste de isolamento com 404).
- [ ] Um anexo com falha nunca trava a home: em todo caso de erro, o envio só com texto continua
      possível.
- [ ] Um upload de 30 MB não muda o pico de memória da task do squad além do tamanho de uma parte
      do multipart.
- [ ] Na ingestão, o original nunca é carregado na memória: ele fica só no arquivo temporário.
- [ ] Nenhum upload incompleto fica no bucket depois de um cancelamento.

## Riscos para o Design

- **Mudança de comportamento do RAG da !605 (D-11).** O RAG-05 e o RAG-06 (base única do tenant com
  prioridade da sessão) deixam de valer para a lente. É preciso revisar os testes de aceite da !605
  e registrar uma AD nova em `decisions.md` que supera a parte da D-1 do RAG sobre o alcance da
  lente. As sessões que já rodaram não mudam.

- **Gateway no caminho do upload.** O proxy `/squad` usa `proxyPayloads: false`, então o corpo
  passa em stream até o squad. Isso foi conferido no código. **Falta confirmar** se o `bodyLimit`
  (`UPLOAD_MAX_FILE_SIZE_BYTES`) vale nesse modo. Se valer, ele limita o tamanho máximo do upload.
- **Disco efêmero da task Fargate.** O padrão é 20 GiB. O tamanho máximo de anexo vezes
  `INGESTION_CONCURRENCY` precisa caber nisso com folga.
- **Sem dependência nova e sem migration de RAG:** `pypdf`, `python-docx` e `boto3` já estão no
  projeto. O `orch_document` ganha só as colunas do resumo (ANX-03).
- **Autenticação do SSE.** O `EventSource` não manda header `Authorization`. O Design precisa
  reaproveitar o padrão que o stream da sessão já usa (ticket ou fetch-stream).
- **IAM da task.** O squad precisa de `s3:PutObject`, `s3:AbortMultipartUpload`,
  `s3:ListMultipartUploadParts`, `s3:GetObject` e `s3:DeleteObject` no prefixo `tenants/*/squad/`.
  Isso é pendência da !605 e soma-se à regra de ciclo de vida do bucket.
