# api-ai-squad-v4 — pausa HITL da fase no motor `graph`

Escopo: **Large** (motor `graph`, domínio do run, SSE da sessão, rota compat nova, front).
Continua `api-ai-squad-v4-motor-langgraph` (LG-33 adiou: "`gate` e `hitl` não pausam nesta onda")
e `api-ai-squad-v4-session-stream-cancel` (SSC).

## Problema

Em `/canvas/triage`, "Executar" cria a sessão (`POST /squad/v1/session`) e o motor v4 `graph`
(default, `RUN_ENGINE_DEFAULT=graph`) roda TODAS as fases em sequência. As fases marcadas no
Studio para pausar (`ai_crew.squad_phase.hitl` = `manual`/`sempre`) não param: o `PhaseSpec` nem
carrega o `hitl`, o SSE da sessão não tem frame `gate` e o detalhe devolve `paused_gate: null`.

Exemplo (banco local, cliente Febraban): `opportunity-committee`, fase 0 *Setup & Enquadramento*
(`frame-challenge`, `gate=framing`, `hitl=manual`) deveria parar para o usuário validar o problema
e os critérios antes da Geração de Ideias. Hoje segue direto até o entregável.

O front JÁ tem a UI do gate da v1 (`CanvasView` `onGate`/`approveGate`, `GateChatCard`
"Aprovar e continuar", ajuste digitado no composer), mas aprova em rotas v1
(`/squad/sessions/{id}/approve`) que a v4 não serve.

## Decisões (usuário, 15/10/2026) — detalhes em `context.md`

- **D-1 Pausa = o dado da fase.** Pausa toda fase com `hitl ≠ nunca` (`manual` OU `sempre`). O modo
  Auto/Manual da sessão NÃO influencia; `POST /squad/v1/session` segue sem campo `hitl`.
- **D-2 Reusar a UI de gate do front.** v4 emite o frame `gate`, preenche `paused_gate` e ganha
  `POST /squad/v1/session/{id}/approve {adjustment?, winner?}`. Front só troca a URL (+ título
  genérico para fase sem `gate`).
- **D-3 Só o dado do Studio manda.** Sem ajuste de dado: a fase 5 (Priorização, `gate=winner`,
  `hitl=nunca`) do Comitê NÃO pausa. Quem quiser, marca no Studio.

## Requisitos

| ID | Requisito |
|---|---|
| HITL-01 | `PhaseSpec` carrega `human_review` (de `squad_phase.hitl`); `pauses` = `human_review ∈ {manual, sempre}`. Cache do plano (`session_codec`) inclui o campo, com default `nunca` para entradas antigas |
| HITL-02 | Ao FECHAR uma fase que pausa (motor `graph`), na MESMA transação: o passo da fase fica `SUCCEEDED`, o índice avança, abre-se um pedido humano do tipo gate ligado ao passo da fase, e o run vai `RUNNING → WAITING_HUMAN`. O grafo termina sem rodar a próxima fase e libera o lease |
| HITL-03 | Fase pulada (`skip_phase`) NÃO pausa. A última fase marcada pausa também (revisto em 22/10): o run espera com `index == len(phases)`, e a aprovação segue direto para `deliverable` → `finish` |
| HITL-04 | Retomada: run `WAITING_HUMAN` reenfileirado (`QUEUED`) segue da fase SEGUINTE à pausada; a fase pausada não roda de novo nem pausa de novo |
| HITL-05 | O texto aprovado (ajuste e/ou vencedora) entra no `prior` das fases seguintes logo após o texto da fase pausada, como na v1: `## Ajuste do facilitador (substitui o acima)\n<texto>`; vencedora vira `Vencedora confirmada pelo facilitador: <x>.` (antes do ajuste). Aprovação sem texto não acrescenta nada. Vale também para o `briefing` e o entregável (o chat fica fora). O ajuste nunca é resumido junto com a fase antiga |
| HITL-15 | Enquanto o run aguarda, o `plan` mostra a fase seguinte como `pending` (não `running`) |
| HITL-06 | Stream `GET /squad/v1/session/{id}/stream`: com o run `WAITING_HUMAN` e gate aberto, emite `gate {kind, phase_id}` UMA vez (depois do `phase` da fase pausada e do `progress`), NÃO emite `ended` e mantém o stream aberto. Quem chega no meio recebe o mesmo `gate`. Retomado, o stream segue com as próximas fases |
| HITL-07 | `kind` = `squad_phase.gate` quando for `framing` ou `winner`; senão `review`. `phase_id` = chave da fase pausada |
| HITL-08 | `GET /squad/v1/session/{id}` com o run aguardando: `status: "awaiting"` e `paused_gate: {kind, phase_id}`; nos demais casos `paused_gate: null` |
| HITL-09 | `POST /squad/v1/session/{id}/approve` (`runs:write`, JWT), body `{adjustment?: str, winner?: str}` (`extra=forbid`, cada um ≤ 20000) → 200 `{session_id, status: "running"}`; responde o gate aberto, run `WAITING_HUMAN → QUEUED`, acorda os workers |
| HITL-10 | Approve: outro tenant, inexistente ou id malformado → 404; run sem gate aberto (não `WAITING_HUMAN`) → 409; segundo approve concorrente → 409 (nunca dois reenfileiramentos) |
| HITL-11 | Cancel de um run aguardando segue valendo (fecha o pedido aberto, `ended {status: interrupted}`) |
| HITL-12 | Motor `loop` e o `REQUEST_HUMAN` existente não mudam; `/api/v1/runs/{id}/human-requests` segue funcionando (o gate aparece lá como pedido aberto) |
| HITL-13 | Front: `approveSquadGate` chama `/squad/v1/session/{id}/approve`; `gateTitle`/`gateHint` têm texto genérico para `kind: "review"`; o toggle Auto/Manual não chama mais o `PATCH /squad/sessions/{id}/hitl` da v1 (a v4 não o serve e o modo não influencia, D-1) |
| HITL-14 | Nada de provider, modelo, tokens, tenant ou texto do pedido interno nos frames (SSC-09) |

## Fora de escopo

- Modo Auto/Manual da sessão e `PATCH …/hitl` (D-1).
- Expiração/timeout de sessão aguardando.
- Pausa em `gate` sem `hitl` (regra da v1), ajuste de dado do Comitê (D-3).
- Mudar o motor `loop`.

## Critério de aceite (UAT)

No local, cliente Febraban, `/canvas/triage` → Comitê de Oportunidades → Executar:
1. A fase *Setup & Enquadramento* fecha e o canvas mostra o card "Valide o problema e os critérios"; a
   fase 1 NÃO começa (log/SSE parados, sessão `awaiting` na biblioteca).
2. Recarregar a página reabre o card (catch-up).
3. Digitar um ajuste e enviar → a sessão segue da fase 1 até o entregável, e o ajuste aparece no
   contexto das fases seguintes (trace/prompt).
4. Squad sem fase `hitl` roda direto, como hoje.
