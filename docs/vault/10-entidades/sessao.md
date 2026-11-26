---
tipo: entidade
tags: [execucao, sessao, v4]
aliases: [Sessão, Sessões, Run, orch_run, Sala de sessão, SessionDetail, Execução]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/run.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_summary.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_session.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_actions.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_sessions_router.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/lease.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/repositories.py
  - apps/api-ai-squad/docs/decisions.md (AD-24, AD-25, AD-33, AD-35)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (trava, AD-38 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-43, AD-44, AD-45, AD-48 a criar)
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/sala.md
---

# Sessão

> [!abstract] Em uma frase
> Uma sessão é uma execução de um [[squad]] sobre um desafio, pedida por uma pessoa de um cliente: ela entra numa fila, roda as fases, pode parar para validação, e termina com um [[entregavel|entregável]], com erro ou interrompida.

## Para que serve

A sessão é o que o cliente compra de fato: alguém escreve um desafio, escolhe (ou aceita a sugestão de) um squad, e o squad trabalha. Tudo o que ela produz fica guardado: as fases já fechadas, o entregável, o chat, o custo. Fechar a aba, perder a conexão ou voltar dias depois não muda nada, porque o estado mora no banco e não no navegador nem num processo vivo.

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da `develop` (até a AD-35 e a migration `v4_0017`). A trava tem spec em `docs/handoff-backend/41-chat-da-sala-no-v4.md`; contexto novo, refazer e versões, em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`. O resto desta nota já está na `develop`.

Três regras de convivência valem para toda sessão:

- **Uma por vez por cliente.** Cada cliente tem uma sessão em andamento de cada vez; as outras esperam na fila, por ordem de chegada. Uma sessão parada esperando validação também segura a vaga.
- **Uma pessoa por vez na sala.** 🎯 Quem abre a sessão vai travá-la; outra pessoa vê "Em edição por {nome}" até a primeira sair.
- **O que terminou não roda de novo.** Rodar de novo uma sessão que falhou retoma do ponto onde ela parou; refazer uma sessão concluída 🎯 vai criar uma nova versão ao lado.

## Como funciona

### O ciclo de vida

```mermaid
stateDiagram-v2
  [*] --> QUEUED: criada (home, triagem; refazer é alvo)
  QUEUED --> RUNNING: um executor a pega (cabeça da fila do cliente)
  RUNNING --> WAITING_HUMAN: fase marcada para validação fechou
  WAITING_HUMAN --> QUEUED: a pessoa aprova (com ou sem ajuste)
  RUNNING --> QUEUED: posse vencida ou desligamento do processo
  RUNNING --> COMPLETED: entregável montado
  RUNNING --> FAILED: limite, erro do provedor, erro inesperado
  QUEUED --> CANCELLED: Interromper
  RUNNING --> CANCELLED: Interromper
  WAITING_HUMAN --> CANCELLED: Interromper
  FAILED --> QUEUED: Rodar de novo
  CANCELLED --> QUEUED: Rodar de novo
  COMPLETED --> [*]
```

O banco tem seis estados, e a tela fala com cinco palavras (mais a fila):

| Estado no banco | Status que a tela recebe | Rótulo na lista de sessões |
|---|---|---|
| `QUEUED` com outra sessão do cliente à frente | `queued` | Na fila · N à frente |
| `QUEUED` sem ninguém à frente | `running` | Em andamento |
| `RUNNING` | `running` | Em andamento |
| `WAITING_HUMAN` | `awaiting` | Em andamento · aguardando sua resposta |
| `COMPLETED` | `done` | (sem rótulo: é o caso comum) |
| `FAILED` | `error` | Erro na execução |
| `CANCELLED` | `interrupted` | Interrompido |

A sessão `QUEUED` sem ninguém à frente aparece como em andamento de propósito: o executor está a segundos de pegá-la.

### A fila por cliente

Cada cliente tem no máximo uma sessão em andamento (`RUNNING` ou `WAITING_HUMAN`). Quando ela termina, é interrompida ou é aprovada no gate, o executor é acordado e pega a sessão mais antiga daquele cliente que está esperando. A posição na fila conta as sessões em andamento do cliente mais as que chegaram antes. Ela vem na criação, na lista, no detalhe e ao vivo no acompanhamento da sala.

A trava da fila está no executor, não na criação: o pedido sempre é aceito e enfileirado. Uma sessão parada no gate segura a vaga até alguém aprovar ou interromper; não há tempo-limite.

### O que se pode fazer com uma sessão

| Ação | Na tela | O que acontece |
|---|---|---|
| Criar | o pedido na home ou na triagem | entra na fila com o desafio, o squad e os anexos já prontos |
| Interromper | **Interromper** na barra da sala | vira `CANCELLED` na hora; o que estava em voo termina e é descartado |
| Rodar de novo | **Rodar de novo** na timeline | só para `error` ou `interrupted`: a mesma sessão volta à fila e retoma das fases já fechadas |
| Aprovar o gate | o card da pausa | ver [[validacao-humana]] |
| Conversar | o chat da sala | ver [[chat-da-sessao]]; 🎯 durante a execução, um contexto novo aceito vai entrar na primeira fase que ainda não começou |
| Refazer 🎯 | pela conversa, depois da entrega | vai criar uma sessão derivada, a versão seguinte do entregável; ver [[linhagem]] |
| Renomear | a ficha da sessão | troca só o desafio exibido, em qualquer estado |
| Excluir | a lista de sessões | apaga a sessão com fases, entregável e chat, em qualquer estado |

### Um exemplo

Uma consultora pede ao Comitê de Oportunidades ([[opportunity-committee]]) uma leitura de oportunidades para um banco. Outra sessão do mesmo cliente está rodando, então a dela nasce "Na fila · 1 à frente" e a sala avisa que ela começa sozinha quando chegar a vez. Quando a outra termina, a dela passa a "Em andamento", as fases surgem na aba Arquivos, e depois do enquadramento ela para: "Em andamento · aguardando sua resposta". A consultora escolhe uma opção no card e a sessão volta à fila (sem ninguém à frente, segue na hora). No fim, a aba Entregável abre o resultado.

## O que a pessoa vê na tela

- **Lista de sessões** (`SquadSessionsActivity`): os rótulos da tabela acima, "Em edição por {nome}" (a tela existe; o motor é 🎯) quando outra pessoa está na sala, e "Interrompendo…" logo depois de interromper.
- **Sala** (`CanvasView`): abas **Arquivos** (as fases, que surgem uma a uma) e **Entregável**; o chat (🎯 com a voz da Flint, spec 41) e os avisos do sistema ("Sessão concluída.", "Sessão interrompida.", "A sessão falhou: …", "Sem conexão com o motor."); na barra, **Interromper** enquanto a sessão vive; na timeline, **Rodar de novo** e **Reconectar**.
- **Fila na sala:** a mensagem de abertura avisa que outra sessão do cliente está rodando, e o palco mostra "Aguardando a vez" ou quantas sessões estão à frente.
- **Trava** (a tela existe; o motor é 🎯): com outra pessoa dentro, a sala mostra "Em edição por {nome}" e **Voltar às sessões**.

## Limites de hoje

| O quê | Estado |
|---|---|
| Fila por cliente, uma em andamento, posição ao vivo | ✅ |
| Gate segura a vaga do cliente sem tempo-limite | 🟡 decisão consciente (AD-33, timeout adiado) |
| Trava por pessoa com validade de 90 s | 🎯 (spec 41) |
| Contexto novo durante a execução e refazer com versões | 🎯 (spec 43) |
| Rodar de novo retoma das fases fechadas | ✅ (no `graph`, reabre o passo cortado) |
| Teto de passos, tokens e custo por sessão | ✅ defaults de ambiente; a home não manda limites próprios |
| Escolher o motor por sessão | 🎯 não existe: vale `RUN_ENGINE_DEFAULT` ([[motor]]) |
| Rodar de novo uma sessão concluída | 🪦 recusado: o caminho vai ser refazer, que cria versão nova 🎯 |
| Modo Auto/Manual da sessão | 🪦 saiu: quem pausa é a fase ([[validacao-humana]]) |
| Pinar a revisão do acervo na sessão | 🪦 do motor antigo: a v4 grava a versão do squad (`squad_version`), não um hash de corpus |

## Relações

- [[motor]]: qual motor executa a sessão e como se escolhe.
- [[executor]]: quem pega a sessão da fila, com posse e retomada.
- [[passo]]: o que cada unidade de trabalho grava.
- [[chaves-da-sessao]]: cada campo do run, onde mora e quem lê.
- [[validacao-humana]], [[chat-da-sessao]], [[linhagem]]: a pausa, a conversa e as versões.
- [[entregavel]], [[verificacao]]: o que a sessão produz no fim e como é conferido.
- [[03-execucao]]: a sessão contada de ponta a ponta.
- Jornadas: [[rodar-uma-sessao]], [[validar-e-conversar]].

> [!example]- Para devs e agentes de IA
> **Tabela.** `ai_crew.orch_run` (o run) e as filhas `orch_run_step`, `orch_artifact`, `orch_human_request`, `orch_chat` (🎯 e `orch_run_context`), todas com `ON DELETE CASCADE`. `orch_llm_call.run_id` não tem FK: o log de chamadas sobrevive à exclusão. Campo a campo em [[chaves-da-sessao]].
>
> **Agregado.** `domain/run.py`: `Run` com transições `start`, `wait_for_human`, `resume_after_human`, `complete`, `fail`, `requeue`, `cancel`, `advance_step`, `requeue_for_rerun` (só `FAILED`/`CANCELLED`), `rename_challenge` (qualquer estado) e, 🎯, `derive` (só de `COMPLETED`, spec 43). Terminal (`COMPLETED`, `FAILED`, `CANCELLED`) recusa toda mutação, então um worker atrasado nunca ressuscita o run. `version` é o contador otimista; quem o incrementa é o repositório.
>
> **Status legado.** `session_summary.legacy_status`: `QUEUED→running` (ou `queued` com `queue_position > 0`), `RUNNING→running`, `WAITING_HUMAN→awaiting`, `COMPLETED→done`, `FAILED→error`, `CANCELLED→interrupted`.
>
> **Rotas da sala** (`interfaces/http/compat_session_run_router.py` e `compat_sessions_router.py`, fora do OpenAPI, com JWT, montadas na raiz):
>
> | Rota | O quê |
> |---|---|
> | `POST /squad/v1/session` | `{challenge, squad, client_key?, attachment_ids?}` (até 20 anexos) → `{session_id, status, queue_position, reused?}`. `client_key` reaproveita sessão VIVA do tenant. Anexo não `READY` → 409 |
> | `GET /squad/v1/session` | lista do tenant; 🎯 uma linha por linhagem (AD-45) |
> | `GET /squad/v1/session/{id}` | `SessionDetail`: fases, readout, entregável, `paused_gate`, `queue_position`, `challenge_context`; 🎯 `lock` (AD-38), `version_number` e `root_session_id` (AD-45) |
> | `POST …/{id}/stream/ticket` e `GET …/{id}/stream?ticket=` | SSE por ticket de uso único (Redis); ping a cada 15 s |
> | `POST …/{id}/cancel` | responde `{status: "cancelling"}`; o run já está `CANCELLED` |
> | `POST …/{id}/rerun` | 409 fora de `FAILED`/`CANCELLED`; devolve `resumed_from_phases` (número) e `queue_position` |
> | `POST …/{id}/approve` | `{adjustment?, winner?}`; ver [[validacao-humana]] |
> | `POST`/`DELETE …/{id}/lock` 🎯 | trava (AD-38): 423 `session_locked` com o `lock` no corpo; `DELETE` sempre 204 |
> | `PATCH …/{id}` | `{challenge}` renomeia |
> | `DELETE …/{id}` | apaga em qualquer estado e acorda a fila se estava ativa |
> | `POST`/`GET …/{id}/chat` | Q&A do entregável na `develop` (AD-34); 🎯 classificador, destino e efeito (AD-43). Ver [[chat-da-sessao]] |
> | `POST …/chat/confirm`, `GET …/versions` 🎯 | refazer e versões (AD-45); ver [[linhagem]] |
> | `GET …/{id}/llm-report` | Markdown do uso de LLM, só `mjv-admin` (AD-29); ver [[consumo-de-llm]] |
>
> A API própria da v4 (`/api/v1/runs`, `/api/v1/runs/{id}/events`, `/api/v1/runs/{id}/human-requests`) expõe o mesmo run com outro contrato e aceita `limits` no corpo; a sala não a usa.
>
> **Frames do SSE** (`domain/session_stream.py`, `FrameTracker`): `queue` (`{status: "queued", position}` enquanto espera; `{status: "running", position: 0}` uma vez ao sair), `plan` (`{session_id, total, phases[{phase_id, name, index, status}]}`, com a cauda sintética `__deliverable__` "Entregável" quando há entregável), `progress` (fase `running`/`done`), `phase` (o [[artefato-de-fase]]), `gate` (`{kind, phase_id, question?}`), `ended` (`{status, readout?, readout_format?, error?, degraded?, panel_ok?, panel_total?, data?}`). `readout_format`: `html`, `markdown` ou 🎯 `modulos` (AD-36 a criar, entregável sem template, spec `docs/handoff-backend/39`) no `graph`; `artefatos` no `loop`. Tudo é derivado de um snapshot relido do banco; o evento do Redis só acorda o leitor. Frames nunca levam provedor, modelo, tokens, custo, tenant nem a entrada crua (o stream abre sem JWT).
>
> **Fila (AD-33).** `PostgresRunLeaseManager.claim`/`acquire` só tomam a `QUEUED` mais antiga (`created_at`, `id`) de tenant sem `RUNNING`/`WAITING_HUMAN`; invariante no índice único parcial `uq_orch_run_tenant_em_andamento` (`v4_0016`). Posição: `RunRepository.queue_positions`. Acordar: fim de toda execução no `RunScheduler`, cancelamento de `QUEUED`/`WAITING_HUMAN`, aprovação do gate, exclusão de run ativo.
>
> **Trava (AD-38) 🎯, spec 41 §3.1 a §3.3 e §5.** `orch_run.lock_sub/lock_name/lock_until` (`v4_0019`); `LOCK_TTL` 90 s, a sala renova a cada 30 s; um `UPDATE` com `now()` do banco, sem tocar `version`, e o `save` do agregado não lista as colunas `lock_*`. Por `Principal.sub`: o mesmo usuário em duas abas assume.
>
> **Contexto novo e linhagem 🎯 (AD-44, AD-45, AD-48; `v4_0021`, `v4_0022`, a criar; spec 43 §4).** `orch_run_context` (`since_phase` fixado no aceite, AD-44; advisory lock na corrida, AD-48) e `orch_run.parent_run_id/root_run_id/version_number/derivation` (AD-45; índice único `uq_orch_run_lineage_version`, AD-48). Só runs `graph`.
>
> **Armadilhas.** Rodar de novo reaproveita o MESMO run (não cria versão). `rename_challenge` muda `input.challenge`, o que descasa o relatório de LLM da sugestão da triagem (AD-28). O `client_key` só reaproveita sessão ativa. Sem Redis o ticket do stream não é emitido (503) e a sala fica sem acompanhamento ao vivo; o detalhe continua respondendo.
