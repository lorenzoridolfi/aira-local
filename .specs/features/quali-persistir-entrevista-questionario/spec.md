# Spec — Persistir entrevista e questionário ao gerar via IA

> ⛔ **REVERTIDA (2026-06-15).** Esta feature foi implementada e depois **desfeita** a pedido do
> usuário. Motivo: a entrevista/questionário gravados em `/questionarios/gerar` ficavam **sem persona
> associada** (`persona_id = NULL`), e a associação só ocorre na **próxima etapa** ("Iniciar pesquisa",
> que processa as personas e grava `respostas_entrevista` com `persona_id` correto). Decisão final:
> **a geração do questionário volta a ser efêmera**; a persistência fica **exclusivamente na próxima
> etapa** (fluxo de entrevista existente, não tocado). Todo o código desta feature foi revertido ao
> estado anterior via `git restore`. Documento mantido como registro da decisão.

**Feature slug:** `quali-persistir-entrevista-questionario`
**Escopo:** Large (alteração de endpoint FastAPI + persistência DB + contrato/estado no frontend)
**Status:** ⛔ Revertida — não implementar (ver banner acima)

## Problem Statement

Na tela de **definição do objetivo da entrevista** (`/quali/setup`, `ObjectivesStep`), o clique em
**"Criar questionário"** hoje gera o roteiro via agente de IA, mas o resultado é **100% efêmero**:
fica só em `sessionStorage` (`review.questionnaireBlocks`). A entrevista nunca é registrada no banco
nesse momento, e o questionário gerado não é persistido.

> Esta feature **substitui a decisão "efêmero / sem nova tabela"** da feature anterior
> [`quali-criar-questionario-ia`](../quali-criar-questionario-ia/spec.md). Aquela continua válida na
> geração via IA; o que muda é que agora o ato de gerar **persiste** entrevista + questionário.

Queremos que, ao clicar em "Criar questionário", o sistema **registre a entrevista** no banco e, após
a IA produzir o questionário, **persista o questionário** (perguntas por bloco) na tabela
`respostas_entrevista`, reaproveitando o endpoint existente `POST /personas/questionarios/gerar`.

## Goals

- [ ] Ao clicar em "Criar questionário", criar um registro em `entrevistas` (com `user_id` +
      `tenant_id`, status inicial `pendente`).
- [ ] Após a IA gerar o roteiro, persistir o questionário em `respostas_entrevista` (1 linha por
      pergunta, `resposta`/`persona_id` nulos) e gravar o roteiro em `entrevistas.roteiro`.
- [ ] Fazer isso **dentro do endpoint `POST /personas/questionarios/gerar`** (deixa de ser efêmero),
      devolvendo o `entrevista_id` ao frontend além dos blocos.
- [ ] Reaproveitar as tabelas/infra existentes (`entrevistas`, `respostas_entrevista`,
      `services/entrevista`, `db.*`) — **sem nova tabela nem migração de schema**.

## Decisões adotadas (do pedido do usuário + análise da base)

1. **Endpoint** → alterar `POST /personas/questionarios/gerar` (decisão explícita do usuário). Ele
   passa a: criar entrevista → chamar IA → persistir questionário → retornar `entrevista_id` + blocos.
2. **O que persistir em `respostas_entrevista`** → interpretação **literal** do pedido: uma linha por
   pergunta gerada, com `bloco`, `pergunta`, `resposta = NULL`, `persona_id = NULL`,
   `entrevista_id` preenchido. Adicionalmente, gravar o roteiro normalizado
   (`[{bloco, pergunta}]`) em `entrevistas.roteiro` — é o campo de desenho do roteiro e o que o fluxo
   de "Iniciar pesquisa" consome depois.
3. **Sem migração** → `entrevistas` e `respostas_entrevista` já existem; status `pendente`,
   `total_personas = 0`, `processadas = 0`. Nenhuma coluna nova.
4. **Auth/tenant** → o endpoint passa a depender também de `get_resolved_tenant_id` (hoje usa só
   `get_current_user_id`), necessário para `entrevistas.tenant_id`.

### Interpretações a confirmar na aprovação

- **Granularidade grupo → entrevista (ADOTADO: 1 entrevista por grupo).** O wizard chama o endpoint
  **uma vez por grupo** (`Promise.all` em `use-criar-questionario`). Logo, cada chamada cria **uma
  entrevista** com o roteiro daquele grupo. O front passa a guardar a lista de `entrevista_id` (um por
  grupo). *(Se o desejado for 1 entrevista única com todos os grupos, ajustamos: o endpoint deixa de
  criar entrevista por chamada e passamos a coordenar 1 entrevista no front/serviço.)*
- **Risco semântico (ciente e aceito):** `respostas_entrevista` foi desenhada para **respostas das
  personas**. Inserir as perguntas com `resposta = NULL`/`persona_id = NULL` cria linhas-esqueleto que
  o `GET /entrevistas/{id}/resultados` pode exibir. Mitigação proposta no Design: filtrar linhas com
  `persona_id IS NULL` (ou `resposta IS NULL`) na leitura de resultados. *(Confirmar se aceitável.)*
- **Reexecução / duplicidade:** se o usuário clicar "Criar questionário" novamente, a interpretação
  adotada é **reusar o `entrevista_id` já existente no `review`** (atualizar roteiro + regravar
  `respostas_entrevista`), em vez de criar entrevista nova a cada clique. *(Confirmar.)*

## Out of Scope

| Item | Razão |
| ---- | ----- |
| Processar personas / gravar respostas reais em `respostas_entrevista` | Continua no fluxo "Iniciar pesquisa" (`/quali/forms`) — não é este clique |
| Síntese (`sinteses_entrevista` / `sinteses_perguntas`) | Etapa posterior, intocada |
| Wiring de "Iniciar pesquisa" para **reusar** a entrevista criada aqui (evitar 2ª entrevista) | Follow-up; ver Riscos. Esta feature só cobre o clique "Criar questionário" |
| Nova tabela / migração de schema | Reusa `entrevistas` + `respostas_entrevista` |
| SSE / streaming na geração | Mantém resposta JSON síncrona |
| Alterar a geração via IA (prompt, `_llm_structured`) | Reusa o `services/questionario` atual |

---

## User Stories

### P1: Persistir entrevista + questionário ao clicar "Criar questionário" ⭐ MVP

**User Story:** Como pesquisador, ao definir o objetivo e clicar em "Criar questionário", quero que o
sistema registre a entrevista no banco e salve o questionário gerado pela IA, para que a pesquisa
fique persistida (não só em memória do navegador) e possa ser retomada/listada.

**Why P1:** É o núcleo da feature — transforma a geração efêmera em dado persistido.

**Acceptance Criteria:**

1. WHEN o frontend chama `POST /personas/questionarios/gerar` com o objetivo de um grupo THEN o
   endpoint SHALL criar um registro em `entrevistas` com `user_id`, `tenant_id`, `nome`,
   `status = "pendente"`, `criado_em`, `total_personas = 0`, `processadas = 0` **antes** de retornar.
2. WHEN a entrevista é criada THEN o serviço SHALL solicitar o roteiro à IA (reusando
   `services/questionario.gerar_questionario` → `RoteiroEstruturadoInput`).
3. WHEN a IA retorna o roteiro THEN o endpoint SHALL persistir, para essa `entrevista_id`, **uma linha
   por pergunta** em `respostas_entrevista` (`bloco`, `pergunta`, `resposta = NULL`,
   `persona_id = NULL`, `criado_em`) e SHALL gravar o roteiro normalizado `[{bloco, pergunta}]` em
   `entrevistas.roteiro`.
4. WHEN a persistência conclui THEN o endpoint SHALL responder `200` com `entrevista_id` **e** o
   roteiro no formato atual `{ blocos: [{ titulo_bloco, perguntas[] }] }` (contrato aditivo).
5. WHEN a resposta chega ao frontend THEN o sistema SHALL guardar o `entrevista_id` no `review`
   (por grupo) e seguir o fluxo atual: mapear blocos → `QuestionnaireBlock` e navegar para
   `/quali/forms`.

**Independent Test:** Em `/quali/setup`, preencher um objetivo e clicar "Criar questionário"; verificar
no banco (schema `personas`): (a) novo registro em `entrevistas` com status `pendente` e `roteiro`
preenchido; (b) N linhas em `respostas_entrevista` com `entrevista_id` correto, `resposta`/`persona_id`
nulos; (c) a resposta da API contém `entrevista_id`. O fluxo para `/quali/forms` continua exibindo os
blocos gerados.

---

### P2: Robustez — falha da IA não deixa entrevista órfã

**User Story:** Como pesquisador, se a geração falhar, quero que o sistema não deixe lixo no banco e me
avise, para eu poder tentar de novo sem acumular entrevistas inválidas.

**Why P2:** Persistir antes da IA cria risco de órfãos; importante, mas não bloqueia o caminho feliz.

**Acceptance Criteria:**

1. WHEN a geração da IA falha (timeout/refusal/erro do LLM) THEN o endpoint SHALL **não deixar
   entrevista com roteiro vazio persistida**: ou faz rollback da entrevista criada, ou marca
   `status = "erro"` (decisão no Design) e SHALL retornar erro HTTP (`502`) — **sem** linhas em
   `respostas_entrevista`.
2. WHEN o endpoint retorna erro THEN o frontend SHALL exibir o toast existente
   (`useMutation.errorMessage`) e **não** navegar para `/quali/forms`, preservando os objetivos.
3. WHILE a requisição está em andamento THEN o botão "Criar questionário" SHALL permanecer em loading
   e desabilitado (comportamento atual `busy`/`isGenerating`), sem disparar chamadas duplicadas.

**Independent Test:** Forçar erro do LLM; verificar que nenhuma entrevista com roteiro vazio
permanece (e nenhuma linha em `respostas_entrevista`), o toast aparece e o fluxo não avança.

---

## Edge Cases

- WHEN algum `groupObjective.objetivo` está vazio THEN o botão "Criar questionário" SHALL permanecer
  desabilitado (regra `allFilled` já existente).
- WHEN existem múltiplos grupos THEN o sistema SHALL criar **uma entrevista por grupo**, sem misturar
  roteiros/linhas entre grupos.
- WHEN o usuário clica "Criar questionário" novamente para o mesmo grupo (já há `entrevista_id` no
  `review`) THEN o sistema SHALL **reusar** essa entrevista (atualizar `roteiro` e regravar as linhas de
  `respostas_entrevista`), em vez de criar outra — evitando duplicidade.
- WHEN o roteiro da IA é inválido (sem blocos / bloco sem perguntas) THEN `RoteiroEstruturadoInput`
  SHALL rejeitar e o endpoint SHALL tratar como falha (P2), não persistindo linhas.
- WHEN a leitura de resultados (`GET /entrevistas/{id}/resultados`) roda sobre uma entrevista ainda só
  com o questionário THEN ela SHALL ignorar linhas-esqueleto (`persona_id IS NULL`) para não exibir
  perguntas como se fossem respostas.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| PERSIST-01 | P1: criar `entrevistas` no clique | Design | Pending |
| PERSIST-02 | P1: gerar roteiro via IA (reuso) | Design | Pending |
| PERSIST-03 | P1: gravar linhas em `respostas_entrevista` + `entrevistas.roteiro` | Design | Pending |
| PERSIST-04 | P1: resposta inclui `entrevista_id` (contrato aditivo) | Design | Pending |
| PERSIST-05 | P1: front guarda `entrevista_id` no `review` e navega | Design | Pending |
| PERSIST-06 | P2: falha da IA → sem órfão + erro HTTP | Design | Pending |
| PERSIST-07 | P2: front mantém toast/loading/no-navigate em erro | Design | Pending |
| PERSIST-08 | Edge: reuso de `entrevista_id` (idempotência por grupo) | Design | Pending |
| PERSIST-09 | Edge: leitura de resultados ignora linhas-esqueleto | Design | Pending |

**ID format:** `PERSIST-NN`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 9 total, 0 mapeados a tasks (preenchido em tasks.md)

---

## Success Criteria

- [ ] Clicar "Criar questionário" cria a entrevista e persiste o questionário no banco.
- [ ] `entrevistas.roteiro` e linhas em `respostas_entrevista` refletem o roteiro gerado pela IA.
- [ ] A resposta do endpoint inclui `entrevista_id` e o front o retém no `review`.
- [ ] Falha na IA não deixa entrevista órfã e mostra erro sem avançar.
- [ ] Type-check/lint do `web` e testes do FastAPI passam.

## Arquivos afetados (preliminar)

**Backend (`apps/api-personas-sinteticas-quali`):**
- `routes/questionarios.py` — endpoint passa a criar entrevista + persistir; adiciona
  `Depends(get_resolved_tenant_id)`; novo response model com `entrevista_id`.
- `services/questionario.py` — orquestra: criar entrevista → gerar → persistir (ou nova função
  `criar_entrevista_com_questionario`). Reusa `services/entrevista`/`db`.
- `db.py` — possível helper para inserir linhas de questionário (ou reuso de
  `inserir_respostas_entrevista`) + criar entrevista com `roteiro`/status.
- `schemas.py` — response model `GerarQuestionarioResult` (`entrevista_id` + `blocos`).
- `routes/entrevistas.py` (`/resultados`) — filtrar `persona_id IS NULL` (PERSIST-09).
- `tests/` — teste do serviço/rota (persistência + falha).

**Frontend (`apps/web`):**
- `services/questionario-api.ts` — tipo de resposta passa a incluir `entrevista_id`.
- `hooks/use-criar-questionario.ts` — propagar `entrevista_id` por grupo.
- `QualiResearchView.tsx` (`handleRun`) — guardar `entrevista_id`(s) no `review`.
- `providers/ReviewContext.tsx` — campo para `entrevista_id` por grupo (ex.: em `GroupObjective` ou
  `entrevistaIds`).
</content>
</invoke>
