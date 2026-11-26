# api-ai-squad-v4 — relatório de uso da LLM (entrada, saída, motivo, quando, quem)

Pedido (16/10/2026): "a api-ai-squad possui diversas interações com a LLM e preciso que seja
criado um relatório de uso da LLM, onde será necessário informar o input e output para LLM,
descrição do porquê foi requisitado, created_at, nome do usuário. Este relatório deve utilizar
uma skill de design e também deve estar no formato markdown. Salve o markdown em uma pasta.
Vale lembrar que o processo inicia com o desafio, triagem, sugestão de squads, sessão de
trabalho da squad."

Decisões do usuário (16/10): **feature + gerador** (não um documento avulso); pasta
`apps/api-ai-squad/docs/relatorios/`; gravação **sob flag de env, desligada por padrão**.

## Problema

A v4 faz até ~9 tipos de chamada à LLM por jornada (sugestão de squads, convocação, lentes,
debate, consolidação, entregável, juiz, grounding, chat), mas **nenhuma guarda o texto**:

- entrada (mensagens) e saída só vão ao log de debug com `LOG_LLM_PAYLOADS=true` (só local/dev);
- o ledger AD-27 (`UsageReportingLlmGateway`) manda só tokens + `operation` ao api-app — e nem
  está ligado com `LLM_PROVIDER=litellm` (`container.py:_litellm`);
- a sugestão de squads e o Estúdio não deixam nada no banco;
- o nome do usuário vem no JWT (`name`, `email` — api-auth `jwt-token.service.ts`), mas o
  `Principal` só lê `sub`; `orch_run.created_by` guarda o `sub`.

Não há como responder "o que a LLM recebeu e devolveu nesta jornada, por quê, quando, a pedido
de quem".

## Jornada coberta (o "processo" do pedido)

| Etapa | Rota | Chamada de LLM |
| --- | --- | --- |
| 1. Desafio | entra no body das rotas abaixo | **nenhuma** (é o input) |
| 2. Triagem (narração) | `GET /squad/v1/session/triage` | **nenhuma** (`TRIAGE_SCRIPT` estático) |
| 3. Sugestão de squads | `POST /squad/v1/session/suggestions` | `squad_triage` |
| 4. Sessão de trabalho | `POST /squad/v1/session` → worker (`graph`/`loop`) | `squad_orchestration`, `squad_spawn`, `squad_round_robin`, `squad_synthesis`, `squad_quality_gate`, `squad_grounding` |
| 4b. Aprovação HITL | `POST /squad/v1/session/{id}/approve` | **nenhuma** (a resposta entra no contexto das fases seguintes) |
| 5. Chat pós-sessão | `POST /squad/v1/session/{id}/chat` | `squad_chat` |

O relatório mostra as etapas sem LLM explicitamente ("sem chamada de LLM"), para a jornada
ficar inteira e não parecer lacuna.

## Fora do escopo

| Item | Motivo |
| --- | --- |
| Tela no front para o relatório | pedido é Markdown em pasta; front fica para depois |
| Rota HTTP de relatório | gerador é script operacional (`DATABASE_URL`); expor prompts via API pede auth/ACL própria |
| Mudar o ledger AD-27 / contrato do api-app | o log de chamadas é outra tabela, local; o ledger segue tokens-only |
| Ligar o ledger no caminho LiteLLM | defeito real, mas é outra correção (registrar em STATE como pendência) |
| Estúdio (`squad_studio_experts`) no relatório da jornada | não pertence à jornada do desafio; é gravado, mas o relatório de sessão não o lista |
| Retenção/expurgo automático | P3 registrado; flag desligada em homolog/prod mitiga |
| Mascarar PII dentro dos prompts | o conteúdo é do próprio tenant; acesso é ao banco. Registrar como risco |

---

## User stories

### P1: Gravar cada chamada à LLM com entrada, saída, motivo, quando e quem ⭐ MVP

**Como** time da plataforma, **quero** que toda chamada à LLM da v4 fique registrada com o que
foi enviado e devolvido, **para** auditar e explicar o uso.

1. **RL-01** WHEN `LLM_CALL_LOG_ENABLED=true` e uma chamada do `LlmGateway` termina com sucesso
   THEN o sistema SHALL gravar uma linha em `ai_crew.orch_llm_call` com: `id`, `tenant_id`,
   `correlation_id`, `run_id` (quando a chamada é de um run), `operation`, `call_role`,
   `purpose` (texto do motivo), `model` (deployment), `input` (mensagens enviadas, JSONB, na
   ordem, com `role` e `content`), `output` (texto ou JSON devolvido; tool calls quando houver),
   `input_tokens`, `output_tokens`, `latency_ms`, `user_id`, `user_name`, `challenge_digest`,
   `status='ok'`, `created_at` (UTC, instante da resposta).
2. **RL-02** WHEN a chamada falha (exceção do provedor) THEN o sistema SHALL gravar a linha com
   `status='error'`, `error` (classe + mensagem curta), `output` nulo, e SHALL relançar a
   exceção original sem alteração.
3. **RL-03** WHEN a gravação falha (banco fora, erro de serialização) THEN a chamada SHALL
   seguir normalmente (fail-open) e o sistema SHALL logar `llm_call_log_failed` sem o conteúdo.
4. **RL-04** WHEN `LLM_CALL_LOG_ENABLED` está ausente ou `false` THEN nada SHALL ser gravado e
   o decorator SHALL nem ser montado (custo zero). Default `false` em qualquer `ENV`.
5. **RL-05** O registro SHALL valer para os provedores `azure_openai` **e** `litellm` (o
   decorator envolve o gateway nos dois caminhos do `container`); `fake` só em testes.
6. **RL-06** A gravação SHALL rodar fora do caminho crítico: não segura o slot do rate limiter
   nem a transação do step (sessão de banco própria, curta).

### P1: Motivo legível por chamada ⭐ MVP

**Como** leitor do relatório, **quero** saber por que cada chamada foi feita.

1. **RL-07** `purpose` SHALL ser `"<descrição da operação> — <detalhe>"`, onde a descrição vem
   de um catálogo fixo por `operation` (ex.: `squad_triage` → "Sugerir squads para o desafio";
   `squad_spawn` → "Lente de um especialista sobre a fase") e o detalhe vem do ponto de chamada
   quando conhecido (fase, participante/assento, método, tentativa de reparo).
2. **RL-08** WHEN o ponto de chamada não informa detalhe THEN `purpose` SHALL ser só a
   descrição da operação (nunca vazio). Operação fora do catálogo → `"Chamada <operation>"`.

### P1: Nome do usuário ⭐ MVP

1. **RL-09** O `Principal` SHALL carregar `name` (claim `name`; ausente → `None`) além do `sub`.
2. **RL-10** WHEN um run é criado THEN `orch_run.created_by_name` SHALL guardar o nome de quem o
   criou, para o worker (que não tem o token) atribuir as chamadas do run.
3. **RL-11** `user_name` da chamada SHALL vir do escopo: nas rotas (sugestão, chat) do
   principal; no run, de `orch_run.created_by_name`. Runs antigos (coluna nula) → `user_name`
   nulo e o relatório mostra o `user_id`.

### P1: Ligar a jornada ponta a ponta ⭐ MVP

1. **RL-12** `challenge_digest` SHALL ser o SHA-256 do desafio normalizado (trim + espaços
   colapsados) — na sugestão, do `challenge` do body; no run e no chat, de `orch_run.input.challenge`.
   O texto do desafio não é duplicado na coluna.
2. **RL-13** Chamadas de run SHALL ter `run_id`; chamadas de chat do run SHALL ter o `run_id` da
   sessão; a sugestão não tem `run_id`.

### P1: Gerar o relatório em Markdown na pasta ⭐ MVP

**Como** time da plataforma, **quero** rodar um comando e obter um Markdown legível da jornada.

1. **RL-14** WHEN executo `uv run python -m scripts.llm_usage_report --session <run_id>` THEN o
   script SHALL ler o banco **só por `DATABASE_URL`** e escrever
   `docs/relatorios/<AAAA-MM-DD>-sessao-<run_id curto>.md`, imprimindo o caminho.
2. **RL-15** O relatório SHALL conter: cabeçalho (sessão, squad, tenant, usuário, período,
   desafio); resumo (nº de chamadas, tokens in/out, latência total, por etapa); a jornada
   (Desafio → Triagem → Sugestão → Sessão → Chat) com etapas sem LLM marcadas; e, por chamada,
   na ordem de `created_at`: nº, `created_at`, usuário (`user_name` ou `user_id`), operação,
   motivo, modelo, tokens, latência, status, **entrada** e **saída** completas.
3. **RL-16** A sugestão de squads SHALL entrar no relatório da sessão quando houver chamada
   `squad_triage` do mesmo `tenant_id`, mesmo `user_id`, mesmo `challenge_digest` e
   `created_at` até 24 h antes do `created_at` do run (a mais recente; sem match → "não
   registrada").
4. **RL-17** Entrada/saída longas SHALL ir em `<details>` recolhível (GitHub/GitLab renderizam),
   com o conteúdo em bloco de código cercado que não quebre com crases internas.
5. **RL-18** WHEN a sessão não existe ou não tem chamadas gravadas THEN o script SHALL sair com
   código ≠ 0 e mensagem clara (ex.: "flag LLM_CALL_LOG_ENABLED estava desligada?"), sem
   criar arquivo.
6. **RL-19** O layout do Markdown SHALL seguir uma skill de design (hierarquia, tabelas de
   resumo, legenda) — template documentado no design.

### P2: Relatório por período/usuário

1. **RL-20** `--tenant <id> --since <data> [--until] [--user <id>]` SHALL gerar
   `docs/relatorios/<AAAA-MM-DD>-tenant-<id curto>.md` agrupando por sessão (e sugestões
   avulsas), com o mesmo bloco por chamada.

### P3

- **RL-21** Retenção: expurgo de `orch_llm_call` com mais de N dias (script ou job).

## Edge cases

- Chamada sem escopo (`usage_scope_missing`) → grava com `tenant_id='unknown'`? **Não**: não
  grava e loga `llm_call_log_scope_missing` (mesmo critério do ledger; `tenant_id` é NOT NULL).
- Retry do orquestrador (`MAX_DECISION_RETRIES`) → cada tentativa é uma linha; o detalhe do
  motivo diz "tentativa N".
- Saída estruturada (`response_format` JSON) → `output` guarda o JSON como veio; o relatório
  formata como ```json.
- Tool loop (lente com `abrir_dossie`) → cada ida à LLM é uma linha; `output` inclui as
  `tool_calls` pedidas.
- Lentes paralelas → `created_at` pode empatar; ordem estável por `(created_at, id)`.
- Conteúdo com crases ``` → cerca com 4+ crases (maior sequência interna + 1).

## Rastreabilidade

| ID | Story | Status |
| --- | --- | --- |
| RL-01..06 | P1 gravar chamada | Pending |
| RL-07..08 | P1 motivo | Pending |
| RL-09..11 | P1 nome do usuário | Pending |
| RL-12..13 | P1 jornada | Pending |
| RL-14..19 | P1 relatório | Pending |
| RL-20 | P2 por período | Pending |
| RL-21 | P3 retenção | Pending |

## Critérios de sucesso

- [ ] Uma jornada local completa (sugestão → sessão `graph` → chat) com a flag ligada gera um
      Markdown em `docs/relatorios/` com todas as chamadas, entrada/saída, motivo, `created_at`
      e nome do usuário.
- [ ] Com a flag desligada, nenhuma linha é gravada e os testes existentes do gateway seguem verdes.
- [ ] Falha do banco de log não derruba nenhuma chamada (teste).

---

## Iteração 2 — prompt gravado explicitamente e visível na linha do tempo (16/10/2026)

Pedido: "na linha do tempo contém a descrição do motivo, mas não tem o conteúdo textual do
prompt. GRAVE EXPLICITAMENTE O PROMPT QUE É ENVIADO PARA A LLM."

Achado: o prompt já ia em `input` (JSONB, lista de mensagens) e no relatório só dentro de
`<details>` recolhidos na seção "Chamadas", longe da linha do tempo (relatório de 2,2 MB).

- **RL-22** `orch_llm_call.prompt text NOT NULL`: o texto exato enviado à LLM, todas as
  mensagens na ordem em que foram enviadas, cada uma com cabeçalho do papel
  (`### system`, `### user`, `### assistant`, `### tool <nome>`); tool calls pedidas pelo
  assistente entram como `nome(argumentos JSON)`. Conteúdo sem alteração (sem corte, sem trim).
  Gerado por função pura `render_prompt(messages)` no application, a mesma usada pelo backfill.
- **RL-23** Migration `v4_0006_llm_call_prompt`: adiciona a coluna, preenche as linhas
  existentes a partir de `input` (mesmo formato do RL-22) e só então aplica `NOT NULL`.
- **RL-24** Relatório: a "Linha do tempo" passa a ter, por chamada e na ordem cronológica, o
  cabeçalho (nº, quando, etapa, motivo), a tabela de campos, **"Prompt enviado"** com o
  conteúdo de `prompt` **aberto** (sem `<details>`) e **"Resposta"** aberta. A tabela compacta
  vira **"Índice"** com link (âncora) para cada chamada. A seção "Chamadas" separada deixa de
  existir (o conteúdo não é duplicado).
- **RL-25** Linha antiga sem `prompt` (não deve existir após o backfill) → o relatório monta o
  texto a partir de `input` com a mesma regra.

| ID | Status |
| --- | --- |
| RL-22..25 | Done |

---

## Iteração 3 — o script imprime, não salva (16/10/2026)

Pedido: "faça o script imprimir na tela em vez de salvar". **Supera RL-14** quanto à saída:
`scripts.llm_usage_report --session <id>` escreve o Markdown no **stdout** e nada em disco
(sai o `--out` e o nome de arquivo; quem quiser arquivo redireciona `> relatorio.md`). Erros e
"sessão sem chamadas" seguem no stderr com saída ≠ 0 e stdout vazio. A exportação HTTP (AD-29)
já montava em memória e devolvia direto ao front, sem gravar — sem mudança.
