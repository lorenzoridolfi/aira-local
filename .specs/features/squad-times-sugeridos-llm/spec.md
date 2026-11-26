# Times sugeridos pela LLM na triagem do aira-squad — Specification

## Problem Statement

A triagem do `aira-squad` no front **simula** a escolha do time. O "time sugerido" sai de um
ranqueamento por keywords rodando no navegador (`lib/select-squad.ts`) que parte de um default
hardcoded — `DEFAULT_SQUAD_ID = "squad-innovation-v3"` — e **só** perde para um time que bata
estritamente mais keywords. Na prática, quase todo desafio cai no mesmo time. Nenhuma LLM é
consultada: a máquina de estados (`lib/triage-agent.ts`) avança por timer de 900 ms e injeta
falha por `mockErrorRate()`.

Do outro lado, ao clicar **Executar**, o front manda
`catalog.engineSlugOf(displaySquad.id) ?? DEFAULT_ENGINE_SQUAD` (`"innovation-crew-v3"`). Se o time
selecionado não tiver `engineSlug` no catálogo, **o backend roda um time diferente do que estava na
tela, em silêncio** — o mesmo padrão de falha do "defaults de laboratório" que já produziu
entregável vazio em dev.

E o backend não tem por onde ajudar: `grep` por suggest/triage em `apps/api-ai-squad` só acha
`/squad/catalog/suggestion` (banner proativo do hub) e `/squad/catalog/triage-script` (templates de
narração). **Não existe endpoint de sugestão de times.**

## Goals

- [ ] O time sugerido vem 100% do backend, escolhido por LLM sobre o catálogo REAL — zero heurística
      de seleção de time no navegador.
- [ ] Nenhum squad/time default ou mock sobrevive no caminho de triagem e execução do front
      (`DEFAULT_SQUAD_ID`, `DEFAULT_ENGINE_SQUAD`, `engineSquadFor`, `MOCK_SESSION_NAMES`).
- [ ] O `POST /squad/sessions` disparado pelo botão Executar carrega o `engineSlug` do time
      **selecionado na tela**, sem coalescência para default. Sem slug ⇒ erro visível, não execução.
- [ ] Falha da sugestão é fail-loud: sem time, sem botão Executar.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Enviar os `expertIds` ativos no `POST /squad/sessions` | Decisão D3: o contrato `CreateSession` não tem o campo e o `CrewRunner` não sabe rodar um subconjunto de membros. Escopo próprio. |
| Persistir/auditar o histórico de sugestões da LLM | Nenhum consumidor pediu. A sugestão é efêmera por desafio. |
| Mocks do front fora do domínio "time" (`MOCK_PERSONA_GROUPS`, `MOCK_DELIVERIES`, `MOCK_MJV_TEAM`, `MOCK_VERSIONS`, `expert-avatar`) | Não são squads/times; o pedido é sobre times sugeridos e time selecionado. |
| Edição/CRUD do catálogo de times | Catálogo é leitura nesta onda (ver `aira-squad-catalog-backend`). |
| `features/aira-squad-legacy` | Feature congelada; a ativa é `features/aira-squad`. |
| Escolher modelo/provider da triagem por env nova | Reusa `get_llm_provider()` (o provider de fases já configurado). Env obrigatória nova quebraria o deploy — ver `API_PORT` em `api-ai-squad-sem-defaults`. |

---

## User Stories

### P1: Times sugeridos pela LLM a partir do desafio ⭐ MVP

**User Story**: Como usuário do hub, quero que o orquestrador leia o meu desafio e me traga os times
mais aderentes do catálogo real, para eu não depender de adivinhar qual time serve.

**Why P1**: É a razão da feature. Sem isso a triagem continua teatro com um time fixo.

**Acceptance Criteria**:

1. WHEN o usuário confirma o entendimento do desafio no checkpoint THEN o front SHALL chamar
   `POST /squad/triage/suggest` com o desafio e SHALL exibir o ranking devolvido.
2. WHEN o backend recebe `POST /squad/triage/suggest` com um desafio não vazio THEN o serviço SHALL
   consultar a LLM configurada (`get_llm_provider()`) passando **apenas** os times `status="live"`
   **com `engineSlug` não nulo** do catálogo persistido, e SHALL devolver até `limit` times ordenados
   por aderência, cada um com `squadId`, `engineSlug` e `rationale`.
3. WHEN a LLM devolve um `squadId` que não existe no catálogo (alucinação) THEN o serviço SHALL
   descartar esse item e SHALL manter os válidos.
4. WHEN nenhum item válido sobra após o descarte THEN o serviço SHALL responder **502** com detalhe
   explícito — nunca um time arbitrário.
5. WHEN o catálogo está indisponível (banco fora) THEN o serviço SHALL responder **503**, no mesmo
   padrão de `routes/catalog.py`.
6. WHEN o desafio chega vazio ou só com espaços THEN o serviço SHALL responder **422**.

**Independent Test**: `POST /squad/triage/suggest {"challenge": "reduzir churn de assinantes B2B"}`
com provider `stub` devolve ≥1 sugestão cujos `squadId` existem em `GET /squad/catalog/squads?status=live`.

---

### P1: Executar envia o time selecionado na tela ⭐ MVP

**User Story**: Como usuário, quero que o time que aparece selecionado na tela seja exatamente o que
roda, para o entregável corresponder ao que eu escolhi.

**Why P1**: É o segundo cenário do pedido e a origem do bug silencioso mais caro (roda outro time).

**Acceptance Criteria**:

1. WHEN o usuário clica **Executar** THEN o front SHALL chamar `createSquadSession` com o
   `engineSlug` do time **selecionado na tela** (o do ranking, ou o escolhido no menu `/`).
2. WHEN o time selecionado não tem `engineSlug` THEN o front SHALL exibir erro e **NÃO** SHALL criar
   sessão — sem coalescer para `DEFAULT_ENGINE_SQUAD`.
3. WHEN nenhum time está selecionado THEN o botão Executar SHALL estar ausente/desabilitado.
4. WHEN o usuário reexecuta uma sessão do histórico (biblioteca → Rodar de novo) THEN o front SHALL
   usar o slug persistido da própria sessão (`SquadSessionSummary.squad`), não um default.

**Independent Test**: com o motor stubado, clicar Executar sobre o 2º time do ranking produz um
`POST /squad/sessions` cujo `squad` é o `engineSlug` do 2º time.

---

### P1: Nenhum time default ou mock no front ⭐ MVP

**User Story**: Como mantenedor, quero que não exista caminho no front capaz de escolher um time
sozinho, para que "o time que rodou" seja sempre rastreável a uma decisão (da LLM ou do usuário).

**Why P1**: Enquanto o default existir, qualquer regressão volta a mascarar falha como sucesso.

**Acceptance Criteria**:

1. WHEN o código é auditado THEN `lib/select-squad.ts` (com `DEFAULT_SQUAD_ID`, `selectSquad`,
   `rankSquads`) SHALL ter sido removido do repositório junto com seu teste.
2. WHEN o código é auditado THEN `DEFAULT_ENGINE_SQUAD` e `engineSquadFor` SHALL ter sido removidos
   de `lib/engine-squads.ts` (o `displaySquadName`, que é normalizador de exibição, permanece).
3. WHEN o código é auditado THEN `MOCK_SESSION_NAMES` SHALL ter sido removido de `CanvasView.tsx`.
4. WHEN `CanvasView.startSquadSession` é chamado THEN o parâmetro `squadSlug` SHALL ser obrigatório
   (sem valor default no parâmetro).
5. WHEN o usuário envia um desafio no canvas em `idle` **sem** time escolhido no menu `/` THEN o
   front SHALL navegar para a triagem (que pedirá a sugestão ao backend), e **NÃO** SHALL iniciar
   sessão com time assumido.

**Independent Test**: `grep -rn "DEFAULT_ENGINE_SQUAD\|DEFAULT_SQUAD_ID\|engineSquadFor\|MOCK_SESSION_NAMES" apps/web/src/features/aira-squad/` sai vazio.

---

### P2: Escolher entre os times sugeridos

**User Story**: Como usuário, quero ver os outros times que o orquestrador considerou e trocar para
um deles, para corrigir a escolha sem reescrever o desafio.

**Why P2**: O P1 já entrega valor com o top-1; a troca informada é o refinamento (e substitui o
"Alternar time" atual, que pega `alternatives[0]` do catálogo inteiro — arbitrário).

**Acceptance Criteria**:

1. WHEN há mais de uma sugestão THEN a tela SHALL listar os demais times sugeridos (nome, missão e
   o `rationale` da LLM) e clicar em um deles SHALL torná-lo o time selecionado.
2. WHEN há exatamente uma sugestão THEN a tela SHALL omitir a lista de alternativas, sem oferecer
   troca para times fora do ranking.
3. WHEN o usuário troca o time selecionado THEN o Executar SHALL passar a enviar o `engineSlug` do
   novo selecionado.

**Independent Test**: com 3 sugestões mockadas na camada de rede, clicar na 3ª muda o card principal
e o payload do Executar.

---

### P2: Narração da triagem amarrada à chamada real

**User Story**: Como usuário, quero que o "Selecionando o squad…" reflita a requisição de verdade,
para não ver a fase concluir antes de existir resposta.

**Why P2**: Não bloqueia o fluxo, mas manter timer sobre chamada real produz a mesma classe de
mentira de UI que a feature está corrigindo (fase "concluída" sem resultado).

**Acceptance Criteria**:

1. WHEN a requisição de sugestão está em voo THEN a fase "Seleção do squad" SHALL permanecer em
   andamento, e SHALL concluir somente na resposta.
2. WHEN a criação da sessão está em voo THEN a fase "Preparação do squad" SHALL permanecer em
   andamento até o `session_id` chegar (ou o erro aparecer).
3. WHEN o código é auditado THEN o timer de passos (`STEP_DURATION_MS`) e o `mockErrorRate()`
   SHALL ter saído do fluxo de triagem.

**Independent Test**: com a promise de `suggestSquads` pendente, a fase de match aparece com spinner
e nenhum card de time é renderizado.

---

## Edge Cases

- WHEN a LLM devolve menos itens que `limit` THEN o serviço SHALL devolver o que veio válido (sem
  completar a lista com times não sugeridos).
- WHEN a LLM devolve o mesmo `squadId` repetido THEN o serviço SHALL deduplicar preservando a
  primeira posição.
- WHEN o catálogo não tem nenhum time `live` com `engineSlug` THEN o serviço SHALL responder **502**
  com detalhe de catálogo sem time executável (não chama a LLM à toa).
- WHEN a chamada de sugestão falha (rede/5xx/timeout) THEN a tela SHALL mostrar erro com "Tentar
  novamente" que refaz **a mesma** requisição, sem exibir time.
- WHEN o usuário escolhe um time pelo menu `/` THEN a escolha manual SHALL vencer o ranking, e a
  requisição de sugestão SHALL ser dispensada.
- WHEN o usuário envia um novo desafio durante uma sugestão em voo THEN a resposta obsoleta SHALL
  ser descartada (não pode selecionar time do desafio anterior).
- WHEN o `limit` recebido está fora de 1..5 THEN o serviço SHALL responder **422**.

---

## Requirement Traceability

| Requirement ID | Story | Fonte | Status | Prova |
| --- | --- | --- | --- | --- |
| TSQ-01 | P1: Times sugeridos | Front chama `POST /squad/triage/suggest` no checkpoint | Implementado | `TriageView.test.tsx` "pede a sugestão ao backend"; `triage-suggest.test.ts` |
| TSQ-02 | P1: Times sugeridos | Endpoint consulta LLM sobre catálogo live+engineSlug | Implementado | `test_routes_triage.py` 200/ordem + "time sem engine_slug não é candidato" |
| TSQ-03 | P1: Times sugeridos | Descarte de `squadId` alucinado | Implementado | `test_routes_triage.py` id inexistente / repetido |
| TSQ-04 | P1: Times sugeridos | 502 quando nada válido sobra | Implementado | `test_routes_triage.py` 502 (só id inexistente / catálogo sem slug / LLM fora) |
| TSQ-05 | P1: Times sugeridos | 503 catálogo fora / 422 desafio vazio / 422 limit inválido | Implementado | `test_routes_triage.py` 503 e 422 |
| TSQ-06 | P1: Executar | Executar envia `engineSlug` do selecionado | Implementado | `TriageView.test.tsx` "trocar de time troca o engineSlug" |
| TSQ-07 | P1: Executar | Sem `engineSlug` ⇒ erro, sem sessão | Implementado | `CanvasView.test.tsx` "plano sem engineSlug NÃO cria sessão" |
| TSQ-08 | P1: Executar | Rodar de novo usa `SquadSessionSummary.squad` | Implementado | `SquadSessionsActivity.rerun.test.tsx` |
| TSQ-09 | P1: Sem defaults | `select-squad.ts` removido | Implementado | arquivo apagado; `grep` vazio |
| TSQ-10 | P1: Sem defaults | `DEFAULT_ENGINE_SQUAD`/`engineSquadFor`/`MOCK_SESSION_NAMES` removidos | Implementado | `grep` vazio; `engine-squads.test.ts` reescrito |
| TSQ-11 | P1: Sem defaults | `startSquadSession` sem slug default; `idle` sem time vai à triagem | Implementado | `CanvasView.test.tsx` "sem plano de triagem, o prompt vai para a triagem" |
| TSQ-12 | P2: Escolher | Lista de alternativas do ranking, seleção por clique | Implementado | `TriageView.test.tsx` "mostra o 1º selecionado e os demais" |
| TSQ-13 | P2: Escolher | 1 sugestão ⇒ sem alternativas | Implementado | `TriageView.test.tsx` "com uma sugestão só" |
| TSQ-14 | P2: Narração | Fases match/finalize amarradas às promises | Implementado | `triage-agent.test.ts` (MATCH_OK/FAIL, FINALIZE_OK/FAIL, RETRY) |
| TSQ-15 | P2: Narração | `STEP_DURATION_MS`/`mockErrorRate` fora da triagem | Implementado | `use-triage-agent.ts` sem timer/mock; suíte verde sem fake timers |

**Coverage:** 15 total, 15 implementados e cobertos por teste automatizado.

⚠ **`Verified` exige a UAT (T11)**, que roda contra o serviço de pé e ainda NÃO foi executada:
rankings distintos para desafios distintos, `squad` gravado na sessão, as duas entradas
(gateway com Bearer **e** ALB direto) e o comportamento com a LLM fora.

---

## Success Criteria

- [ ] Dois desafios de domínios distintos produzem rankings distintos na tela (prova de que a LLM
      decide, não o default).
- [ ] `grep` por `DEFAULT_ENGINE_SQUAD|DEFAULT_SQUAD_ID|engineSquadFor|MOCK_SESSION_NAMES` em
      `apps/web/src/features/aira-squad/` retorna vazio.
- [ ] O `squad` gravado na sessão criada é igual ao `engineSlug` do time selecionado na tela, nas
      duas entradas testadas (via gateway com Bearer **e** direto no ALB — ver
      `project_squad_alb_bypassa_gateway_sem_auth`).
- [ ] Backend: `pytest` verde, incluindo os casos novos de 502/503/422 e de alucinação.
- [ ] Front: `pnpm -C apps/web test` e `pnpm -C apps/web typecheck` verdes.
