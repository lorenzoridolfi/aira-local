# Spec — Mensagens amigáveis no progresso da squad (plan + resume)

**Feature:** `squad-progresso-amigavel`
**Data:** 2026-07-22
**Serviços:** `apps/api-ai-squad` (backend) + `apps/web` (frontend)
**Origem:** bug report — `POST /squad/sessions/{id}/resume` exibe "mensagens nada amigáveis"; antes o front tinha narração amigável do trabalho da squad.

---

## Problema (causa raiz confirmada)

Não é um bug pontual do `/resume` — é uma **assimetria de design** somada a uma **regressão recente**:

1. **Backend:** `analyze` e `plan` emitem eventos SSE `stage` com narração amigável PT-BR (via `RoteiroEmitter`, `roteiro.py`). O `resume` (`work.py:146-188`) **nunca** instanciou `RoteiroEmitter` — só emite `update` com `{"node": <nome cru do nó LangGraph>}` (`sse.py:42-48`).
2. **Backend:** durante o trabalho REAL, tanto `plan` quanto `resume` emitem eventos `update` com nomes de nó **crus e dinâmicos** (`phase_2_parallel-inquiry_consolidate`, `run_agent_node_2`, `independent_check`…). Os nomes são gerados por receita (`phase_{id}_{primitive}` + sufixos — `builder.py:63-135`), **não** são uma lista fixa.
3. **Backend:** falhas viram `event: error` com `{"message": str(exc)}` cru (texto técnico/stack) nos três endpoints (`sse.py:119`, `work.py:66/139/184`).
4. **Frontend:** `plan` e `resume` compartilham `planOnFrame` + `aiHandlers`, e o `aiHandlers` (`CanvasView.tsx:210-237`) **não define `onStage`** → mesmo os `stage` que o `plan` emite são descartados. O card de progresso renderiza `{node}` verbatim (`CanvasView.tsx:781-786`) e o card de erro renderiza a mensagem crua (`CanvasView.tsx:233`, `AiSquadRunCanvas` linha 771).
5. **Regressão:** commit `9cb69e6d` (21/jul) removeu o runtime legado `crew-engine`, que produzia a narração amigável via `appendLog` ("X assumiu a condução da sessão", "consolidou o entregável final"). O fluxo real que ficou nunca ligou o `onStage`, então a narração se perdeu.

## Decisão de abordagem (aprovada pelo usuário)

> **Backend emite `stage` no resume (RoteiroEmitter) + front liga o `onStage`.** Narração **server-owned**, fonte única, consistente com `plan`/`analyze`. (Rejeitado: mapa nó→label no FRONT.)

Consequência da investigação: como os nomes de nó são **dinâmicos** e o `update` cru continua fluindo durante o trabalho real, apenas ligar o `onStage` **não** elimina os nomes crus. Para honrar "server-owned" e realmente entregar mensagens amigáveis, a tradução nó→rótulo PT-BR é feita **no backend** (`project_update`), por regra de **sufixo/prefixo** (não string fixa). Isso é coerente com a decisão (o dicionário mora no servidor, não no front).

## Escopo adicional (aprovado)

- Traduzir mensagens de **erro** cruas → texto amigável PT-BR (server-side, com fallback genérico).
- **Mensagem de enquadramento** no `resume` (hoje o `plan` semeia uma; o `resume` não semeia nada).
- **Deduplicar** fases repetidas no card de progresso (nós/stages repetidos geram linhas duplicadas).

## Fora de escopo

- Streaming de token / conteúdo por nó.
- Expor `phase.name` legível da receita no `update` (exigiria estender `NodeUpdate`/`project_update` para carregar o nome da fase — deferido; hoje só `node` trafega).
- Alterar o comportamento do `dispatcher` (rota HTTP usa `start_team_session`, sem os nós `triage/handoff`).

---

## Requisitos

| ID | Requisito | Verificação |
|----|-----------|-------------|
| **FR-1** | O `resume` emite eventos `stage` de enquadramento (RoteiroEmitter "resume") antes de dirigir o motor, análogo ao `plan`. | Teste: stream do `resume` contém ≥1 frame `event: stage` com `description` PT-BR antes do 1º `update`. |
| **FR-2** | Os eventos `update` de `plan` e `resume` carregam um **rótulo amigável PT-BR** derivado do nome de nó por regra de sufixo/prefixo (server-side), nunca o nome cru. | Teste: `project_update` sobre nós `phase_0_elicit_consolidate`, `run_agent_node_2`, `independent_check`, `phase_3_synthesis_gate`, `_budget_gate` → rótulos amigáveis esperados; nó desconhecido → fallback genérico não-cru. |
| **FR-3** | Falhas no stream (`analyze`/`plan`/`resume`) emitem `event: error` com mensagem **amigável PT-BR**, sem `str(exc)` técnico. Erros de domínio conhecidos (`ContentError`, `ConfigError` e subclasses) recebem texto específico; o resto cai num fallback genérico. | Teste: `friendly_error(ContentError("x"))` e `friendly_error(RuntimeError("boom"))` → mensagens amigáveis; nenhuma contém "Traceback"/nome de classe cru. |
| **FR-4** | O front liga `onStage` no `aiHandlers`, renderizando `stage.description` no card de progresso (corrige `plan` e `resume`). | Manual/RTL: um evento `stage` aparece como texto no card de progresso. |
| **FR-5** | O `resume` semeia uma mensagem de enquadramento amigável no chat ao responder o gate (ex.: "Registrei sua resposta. O squad retomou o trabalho…"). | Manual/RTL: após `handleAiAnswer`, existe uma mensagem assistant de retomada. |
| **FR-6** | O card de progresso **deduplica** rótulos consecutivos iguais (nós repetidos como `run_agent_node_2` e o par active/done de cada stage não duplicam linhas). | RTL: sequência com labels repetidos consecutivos → 1 linha por label. |
| **FR-7** | Falha de rede no front (fetch rejeita) no `resume` mostra mensagem amigável (hoje `handleAiAnswer` faz só `setAiError(String(e))`). | Manual/RTL: rejeição do `resumeSquad` → texto amigável, não `Error: ...`. |

## Mapa de rótulos PT-BR (FR-2) — por sufixo/prefixo, testado antes de `_gate`

| Regra sobre `node` | Rótulo PT-BR |
|---|---|
| começa com `run_agent_node_` **ou** termina em `_entry` | Especialistas trabalhando no desafio… |
| termina em `_consolidate` | Consolidando os resultados… |
| termina em `_designer` | Refinando o entregável… |
| termina em `_budget_gate` (testar **antes** de `_gate`) | Verificando o orçamento da sessão… |
| termina em `_gate` | Preparando ponto de validação… |
| `independent_check` | Verificação de qualidade… |
| `phase_{id}_{primitive}` (sem sufixo) — por primitiva: `elicit`→"Coletando contexto…", `frame-challenge`→"Enquadrando o desafio…", `synthesis`→"Sintetizando a solução…", demais→"Trabalhando na etapa…" | (conforme primitiva) |
| fallback (desconhecido) | Squad em ação… |

> Regra de ouro: testar `_budget_gate` antes de `_gate` (senão o primeiro casa com o segundo).

## Notas de execução

- **Deploy/teste local:** os apps rodam no HOST (compose só sobe infra), então mudanças no `api-ai-squad` SÃO testáveis em `localhost` — não dependem do rebuild da imagem de dev (que roda a imagem antiga, ver memória `project_api_ai_squad_dev_deploy_gap`).
- `apps/web` **não** tem `strictNullChecks` — o `tsc` não pega ausência de nulo; tratar explicitamente (memória `project_web_sem_strict_null_checks`).
- Testes do `api-ai-squad`: seguir o runner já configurado no serviço (pytest).
