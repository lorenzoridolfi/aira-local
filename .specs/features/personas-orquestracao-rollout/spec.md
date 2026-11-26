# Rollout da Orquestração Assíncrona de Personas — Specification

> **Contexto obrigatório antes de ler**: a cadeia `POST /personas/orquestracao → SQS →
> aira-orchestration → aira-persona-orchestration → N× aira-persona-generate → callback`
> **já está implementada e commitada** (spec `.specs/features/personas-orquestracao-assincrona`,
> status Done, T1–T19). Esta spec **não a reimplementa**: fecha as lacunas que impedem que ela
> seja usada de verdade.

## Problem Statement

Hoje a geração de personas roda dentro do processo da `api-personas` (`gerar_direto_sse`),
com no máximo `PERSONAS_CONCURRENCY = 5` personas em paralelo (`asyncio.Semaphore`) e o
resultado amarrado a uma conexão SSE viva — se ela cai, o job cai junto. A alternativa
assíncrona existe em código, mas está inerte: nenhuma das lambdas foi provisionada, as
variáveis que ligam a API à fila não existem em nenhuma env/secret, e nenhum cliente chama
o endpoint. O trabalho aqui é levar a cadeia de "existe no repositório" para "roda em dev,
com o front usando".

## Goals

- [ ] As 3 lambdas e as 2 layers têm deploy reproduzível por comando (SAM + samconfig + buildspec),
      partindo do que já está versionado.
- [ ] `SQS_ORCHESTRATION_QUEUE_URL` e `INTERNAL_ORCHESTRATION_TOKEN` resolvidos pelo Secret Manager
      da `api-personas`, com a solicitação à infra formalizada para tudo que exige permissão que
      a role SSO não tem.
- [ ] `GET /personas/orquestracao/{job_id}/stream` entrega progresso equivalente ao SSE atual,
      lendo o estado do job no Redis — e sobrevive a queda de conexão (reconectar retoma o job).
- [ ] O front escolhe entre o caminho síncrono atual e o assíncrono por `VITE_PERSONAS_ASYNC`,
      sem remover o caminho atual.
- [ ] O caminho assíncrono produz personas equivalentes às do síncrono (mesmo `tema` de prompt,
      mesmo nome de grupo).

## Out of Scope

| Item | Motivo |
| --- | --- |
| Reimplementar a cadeia SQS→Lambda→Redis→callback | Já implementada e testada em `personas-orquestracao-assincrona` |
| Portar as lambdas para o CDK da plataforma | Decisão do usuário: manter SAM com pipeline próprio |
| Aposentar `/personas/gerar-direto/stream` | Decisão do usuário: coexistência sob flag; a remoção é spec futura |
| Limitar o fan-out (reserved concurrency) | Decisão do usuário: fan-out sem teto — ver ROLL-17, que só instrumenta o risco |
| Provisionar ElastiCache/VPC/subnets novos | A infra de rede já existe (`infra/cdk/lib/elasticache-construct.ts`, `network-construct.ts`); aqui só se consomem os valores |
| Deduplicar o motor entre `application/geracao/` e `layers/aira-persona-domain-layer/` | Débito real, mas independente deste rollout; registrar em CONCERNS |

---

## User Stories

### P1: Deploy reproduzível das lambdas ⭐ MVP

**User Story**: Como responsável pelo serviço, quero um comando único e versionado que
publique as 2 layers e as 3 lambdas em um ambiente, para que a cadeia deixe de existir só
no repositório.

**Why P1**: Sem isto, nada mais nesta spec pode ser verificado em ambiente real.

**Acceptance Criteria**:

1. WHEN o deploy é preparado THEN cada projeto SAM (`aira-orchestration`,
   `aira-persona-orchestration`, `aira-persona-generate`, e as 2 layers) SHALL ter um
   `samconfig.toml` versionado com um perfil por ambiente (`dev`, `homolog`, `prod`),
   sem nenhum segredo em texto claro.
2. WHEN o deploy roda THEN a ordem SHALL ser layers → `aira-persona-generate` →
   `aira-persona-orchestration` → `aira-orchestration`, porque os nomes de função são
   referenciados por `!Sub` e por secret, não por `!Ref` entre stacks.
3. WHEN os parâmetros obrigatórios não são fornecidos (`VpcSubnetIds`, `VpcSecurityGroupIds`,
   `RedisHost`, `ApiInternalBaseUrl`, `LlmSecretArn`, `InternalOrchestrationTokenSecretArn`,
   `OrchestrationConfigSecretArn`) THEN o deploy SHALL falhar explicitamente, nunca cair em default.
4. WHEN os templates são validados THEN `cfn-lint` (via `cdk-mcp`) SHALL passar nos 5 templates.

**Independent Test**: `sam validate` + `cfn-lint` nos 5 templates e leitura dos `samconfig.toml`
conferindo que os 7 parâmetros aparecem em cada perfil de ambiente.

---

### P1: CI/CD das lambdas ⭐ MVP

**User Story**: Como time, quero que o deploy das lambdas saia de um pipeline versionado no
repositório, no mesmo modelo dos 6 serviços atuais, e não da máquina de alguém.

**Why P1**: O modelo do repositório é buildspec versionado (`apps/*/buildspec.yml`); um deploy
manual não sobrevive à primeira troca de mão.

**Acceptance Criteria**:

1. WHEN o pipeline é definido THEN SHALL existir `apps/microservices/buildspec.yml` versionado,
   com `runtime-versions: python 3.13` (casando com o runtime dos templates) e os passos
   `sam build` + `sam deploy --no-confirm-changeset` para os 5 stacks na ordem de ROLL-02.
2. WHEN o buildspec é escrito THEN ele SHALL documentar, no topo, que o projeto CodeBuild
   correspondente **ainda não existe** e que criá-lo exige a infra (a role SSO não altera
   projeto do CodeBuild — ver `.specs/features/...codebuild-buildspec-inline`), incluindo o
   nome do projeto esperado e a branch de disparo (`homolog`, como os outros 6).
3. WHEN o pedido à infra é emitido THEN ele SHALL listar, num único documento: projeto CodeBuild
   a criar, permissões IAM do build (CloudFormation, Lambda, IAM PassRole, S3 de artefato, SQS),
   os secrets a criar e os valores de parâmetro por ambiente.

**Independent Test**: o buildspec existe, `python3.13` está entre aspas no YAML, e o documento
de pedido à infra enumera os 5 stacks e os 7 parâmetros.

---

### P1: A api-personas enxerga a fila ⭐ MVP

**User Story**: Como a `api-personas`, preciso resolver a URL da fila e o token interno pelo
Secret Manager, para que `POST /personas/orquestracao` pare de publicar no vazio.

**Why P1**: Hoje `sqs_orchestration_queue_url` tem default `""` — o endpoint responde 202 e a
mensagem não vai a lugar nenhum.

**Acceptance Criteria**:

1. WHEN o serviço sobe com `AWS_SECRET_ARN` setado THEN `SQS_ORCHESTRATION_QUEUE_URL` e
   `INTERNAL_ORCHESTRATION_TOKEN` SHALL vir do secret (não são campos de bootstrap).
2. WHEN `POST /personas/orquestracao` é chamado com `SQS_ORCHESTRATION_QUEUE_URL` vazio THEN o
   sistema SHALL responder 503 com mensagem de indisponibilidade, em vez de 202 seguido de
   silêncio — e SHALL registrar log de erro.
3. WHEN a mensagem falha ao ser publicada no SQS (`botocore` levanta) THEN o endpoint SHALL
   responder 502 e NÃO SHALL devolver `job_id`.
4. WHEN o `.env.example` é lido THEN as duas chaves novas SHALL estar documentadas.

**Independent Test**: pytest com `SQS_ORCHESTRATION_QUEUE_URL=""` esperando 503; e com um fake
de queue que levanta, esperando 502.

---

### P1: SSE do job assíncrono ⭐ MVP

**User Story**: Como usuário gerando personas, quero ver o progresso do job assíncrono como
vejo hoje, e quero que fechar/reabrir a aba não perca o job.

**Why P1**: É a condição para o front migrar; o `GET /status` sozinho não alimenta o componente
de progresso existente.

**Acceptance Criteria**:

1. WHEN `POST /personas/orquestracao` responde THEN o corpo SHALL conter `job_id`, `ticket` e
   `expires_in` — o `EventSource` é GET-only e não envia header (mesmo motivo do ticket de
   `gerar-direto`).
2. WHEN `GET /personas/orquestracao/{job_id}/stream?ticket=…` é chamado com ticket válido THEN o
   sistema SHALL emitir eventos `data:` no mesmo shape do SSE atual (`tipo`, `progresso_percentual`,
   `etapa_global_atual`, `total_etapas`, `sub_etapa`), derivados do hash do job no Redis.
3. WHEN o job chega a `concluido`/`persistido` THEN o stream SHALL emitir o terminal
   `tipo: "concluido"` com a lista de personas e encerrar.
4. WHEN o job está em `erro` THEN o stream SHALL emitir `tipo: "erro"` com `mensagem_erro` do meta
   e encerrar.
5. WHEN o cliente reconecta com o MESMO ticket antes do TTL THEN o stream SHALL retomar do estado
   atual do job — o ticket deste fluxo NÃO é de uso único, ao contrário do de `gerar-direto`
   (lá, um 2º GET re-dispararia a geração; aqui o job roda nas lambdas e reconectar é o
   comportamento desejado).
6. WHEN o ticket é inválido/expirado, ou o `job_id` não pertence ao `sub` do ticket THEN o sistema
   SHALL responder 401/403 sem abrir o stream.
7. WHEN o `job_id` não existe no Redis THEN o sistema SHALL responder 404.
8. WHEN o job não muda de estado por mais que o intervalo de heartbeat THEN o stream SHALL emitir
   `: ping` (reusar `sse_response`), sem fechar.

**Independent Test**: pytest com Redis fake percorrendo `planejado → em_andamento → concluido`,
assert na sequência de eventos; e teste de reconexão com o mesmo ticket devolvendo 200.

---

### P1: Front sob flag, sem remover o caminho atual ⭐ MVP

**User Story**: Como time, quero validar o fluxo assíncrono em dev/homolog sem colocar em risco
a geração que hoje funciona.

**Why P1**: É a condição de rollout segura acordada.

**Acceptance Criteria**:

1. WHEN `VITE_PERSONAS_ASYNC` está ligada THEN `ReviewAttributesView` SHALL usar
   `POST /personas/orquestracao` + `EventSource` do stream do job; quando desligada ou ausente,
   SHALL usar o `gerar-direto/ticket` + `gerar-direto/stream` de hoje.
2. WHEN a flag está ausente THEN o comportamento SHALL ser idêntico ao atual (default OFF),
   travado por teste.
3. WHEN o job assíncrono termina THEN a view SHALL navegar para o mesmo destino do fluxo atual,
   sem ramo de UI novo.
4. WHEN a conexão do `EventSource` cai no meio do job THEN o front SHALL reconectar com o mesmo
   ticket em vez de tratar como `interrompido` (diferença de contrato em relação ao fluxo atual —
   ver ROLL-09).

**Independent Test**: testes do `ReviewAttributesView` com a flag nos dois estados, assertando
qual serviço foi chamado.

---

### P2: Paridade de conteúdo entre os dois caminhos

**User Story**: Como usuário, quero que a persona gerada pelo caminho assíncrono seja equivalente
à do síncrono — não uma variante silenciosa.

**Why P2**: O rollout funciona sem isso, mas a diferença é invisível e só apareceria no conteúdo.

**Acceptance Criteria**:

1. WHEN o payload de orquestração carrega `instrucoes` THEN ele SHALL chegar até o `tema=` do
   prompt de simulação em `construir_persona`, como no caminho síncrono
   (`persona_generation.py:216` usa `tema=instrucoes`). Hoje o campo é aceito pelo endpoint,
   viaja pelo SQS e é descartado — o layer usa `contexto_produto` no lugar.
2. WHEN `grupo` vem vazio/ausente THEN o caminho assíncrono SHALL derivar o nome do grupo das
   instruções pela MESMA regra do síncrono (`_gerar_nome_grupo`), em vez de gravar grupo vazio.
3. WHEN a decisão for manter `contexto_produto` como `tema` THEN a diferença SHALL ser registrada
   explicitamente na spec e o campo `instrucoes` SHALL ser removido do payload publicado, para não
   trafegar dado morto.

**Independent Test**: pytest no layer assertando que o `tema` recebido pelo prompt de simulação
é o `instrucoes` do payload; teste de grupo vazio produzindo nome derivado.

---

### P2: Granularidade de sub-etapa no progresso

**User Story**: Como usuário, quero a mesma barra de progresso detalhada do fluxo atual
("Compondo narrativa…", "Mapeando conhecimento…"), não só "3 de 10 personas".

**Why P2**: Sem isso o stream de ROLL-06 funciona, mas com granularidade N em vez de N×8.

**Acceptance Criteria**:

1. WHEN `construir_persona` avança de etapa THEN ela SHALL invocar um callback opcional
   `on_etapa(chave)` — as etapas já mapeiam 1:1 as chaves de `ETAPAS_PADRAO`
   (`voz`, `narrativa`, `personalidade_axiomas`, `conhecimento_ignorancia`, `ancoras_midia`,
   `resumo`, `prompt`).
2. WHEN `aira-persona-generate` recebe o callback THEN ela SHALL gravar `sub_etapa` na hash da
   persona via `atualizar_progresso_persona` (o parâmetro já existe e hoje nunca é preenchido).
3. WHEN o callback não é passado THEN `construir_persona` SHALL se comportar exatamente como hoje
   (compatibilidade com os testes existentes do layer).
4. WHEN o stream de ROLL-06 lê `sub_etapa` THEN o `progresso_percentual` SHALL usar os pesos de
   `ETAPAS_PADRAO`, batendo com a fórmula do síncrono.

**Independent Test**: pytest do layer contando as invocações do callback (7 por persona) e
pytest da lambda assertando o `sub_etapa` gravado.

---

### P3: Observabilidade do fan-out sem teto

**User Story**: Como quem opera, quero enxergar throttling do provider LLM quando 10+ personas
disparam de uma vez, já que não há teto de concorrência.

**Why P3**: Não bloqueia o rollout; é a rede de segurança da decisão de não limitar.

**Acceptance Criteria**:

1. WHEN uma persona falha por throttling/rate limit THEN a `mensagem_erro` gravada no Redis SHALL
   preservar o tipo do erro, e o log SHALL sair em nível ERROR com `job_id` e `indice`.
2. WHEN o job termina com personas em `erro` THEN o terminal do stream SHALL informar quantas
   falharam, não só quantas foram salvas.

**Independent Test**: pytest simulando exceção de rate limit em uma das personas e assertando o
terminal com a contagem de falhas.

---

## Edge Cases

- WHEN o job existe no Redis mas a chave expira (TTL 24h) no meio do stream THEN o stream SHALL
  encerrar com `tipo: "erro"` explicando expiração, não com um loop infinito de polling.
- WHEN `pendentes` fica negativo (invocação duplicada de `decrementar_pendentes`) THEN o stream
  SHALL tratar `<= 0` como terminal, não exigir igualdade a zero.
- WHEN o callback interno da lambda chega antes de o cliente abrir o stream THEN a primeira
  leitura já encontra `persistido` e o stream SHALL emitir o terminal imediatamente.
- WHEN a flag do front está ligada mas a API responde 503 (fila não configurada) THEN a view
  SHALL exibir erro claro, não cair silenciosamente no caminho síncrono.
- WHEN dois jobs do mesmo usuário rodam em paralelo THEN cada `job_id` SHALL ter seu próprio
  ticket e stream, sem interferência.

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| ROLL-01 | P1 Deploy: samconfig por ambiente | Tasks | Pendente |
| ROLL-02 | P1 Deploy: ordem layers→generate→orchestration→orchestration | Tasks | Pendente |
| ROLL-03 | P1 Deploy: parâmetros obrigatórios sem default | Tasks | Pendente |
| ROLL-04 | P1 CI: buildspec versionado das lambdas | Tasks | Pendente |
| ROLL-05 | P1 CI: pedido à infra (projeto CodeBuild + IAM + secrets) | Tasks | Pendente |
| ROLL-06 | P1 API: envs do secret + 503/502 no disparo | Tasks | Pendente |
| ROLL-07 | P1 SSE: POST devolve job_id + ticket | Tasks | Pendente |
| ROLL-08 | P1 SSE: stream traduz o Redis nos eventos do contrato atual | Tasks | Pendente |
| ROLL-09 | P1 SSE: ticket reutilizável (reconexão retoma) | Tasks | Pendente |
| ROLL-10 | P1 SSE: 401/403/404 e heartbeat | Tasks | Pendente |
| ROLL-11 | P1 Front: flag VITE_PERSONAS_ASYNC, default OFF | Tasks | Pendente |
| ROLL-12 | P1 Front: reconexão em vez de `interrompido` | Tasks | Pendente |
| ROLL-13 | P2 Paridade: `instrucoes` chega ao `tema` | Tasks | Pendente |
| ROLL-14 | P2 Paridade: nome de grupo derivado | Tasks | Pendente |
| ROLL-15 | P2 Progresso: callback `on_etapa` no layer | Tasks | Pendente |
| ROLL-16 | P2 Progresso: `sub_etapa` gravada pela lambda | Tasks | Pendente |
| ROLL-17 | P3 Observabilidade do fan-out | Tasks | Pendente |

**Coverage**: 17 requisitos, 0 órfãos.

## Decisões do usuário (registradas)

| Pergunta | Decisão |
| --- | --- |
| Como acompanhar o progresso | Novo SSE sobre o job no Redis |
| Migração do front | Coexistência sob feature flag |
| Deploy das lambdas | SAM + samconfig + pipeline próprio (não portar para CDK) |
| Teto do fan-out | Sem teto — paralelismo total da Lambda |
