# api-personas — relatório de uso da LLM da geração de personas

Pedido (09/11/2026): "a api-personas possui a geração de personas e preciso que seja criado o
mesmo relatório que hoje ocorre na api-ai-squad."

Referência (paridade): `api-ai-squad-v4-relatorio-uso-llm` (RL-01..25, AD-28),
`api-ai-squad-v4-exportar-relatorio-llm` (EX-01..10) e `api-ai-squad-v4-call-log-sempre`
(CLS: grava sempre, sem flag).

Decisões do usuário (09/11):

| Tema | Decisão |
| --- | --- |
| Unidade do relatório | **por grupo de personas** (o card com ⋮ da Home de personas) |
| O que grava × o que relata | **grava toda chamada** da api-personas (geração, questionário, entrevista, síntese); o relatório do grupo mostra só as operações `persona_*` |
| Entregas | **script (stdout) + rota HTTP só mjv-admin sem modelo + item no ⋮ do card** |

Herdado do squad sem nova pergunta: grava **sempre** (sem flag — a lição do CLS: flag desligada
deixava o relatório vazio em homolog/prod); exportação HTTP **sem modelo/deployment** (regra
"nunca expor a LLM ao cliente"); download `.md`; script lê o banco **só por `DATABASE_URL`**.

## Problema

A api-personas chama a LLM em até 7 operações por geração de grupo (`persona_attributes`,
`persona_profiles`, e por persona `persona_narrative`, `persona_personality_axioms`,
`persona_knowledge_ignorance`, `persona_anchors_media`, `persona_summary`), mas nada guarda o
texto: o ledger do api-app recebe só tokens + `operation`; o log `llm_call` do CloudWatch
(só na `main`) não tem conteúdo. Não há como responder "o que a LLM recebeu e devolveu para gerar
este grupo, por quê, quando, a pedido de quem".

## Jornada coberta (geração de um grupo)

| Etapa | Rota | Chamada de LLM |
| --- | --- | --- |
| 1. Briefing do grupo | entra no body (nome, perfil, instruções) | **nenhuma** (é o input) |
| 2. Atributos sugeridos | `POST /personas/gerar-atributos` (antes de o grupo existir) | `persona_attributes` |
| 3. Criação do grupo | `POST /personas/grupos` | **nenhuma** |
| 4. Perfis | `gerar-direto` (ticket+stream), `gerar`, `gerar-preview` | `persona_profiles` |
| 5. Construção de cada persona | worker por persona | `persona_narrative`, `persona_personality_axioms`, `persona_knowledge_ignorance`, `persona_anchors_media`, `persona_summary` |

## Fora do escopo

| Item | Motivo |
| --- | --- |
| Relatório de entrevista/questionário/síntese | decisão: são gravados, mas o relatório é do grupo e mostra só `persona_*` |
| Log `llm_call` do CloudWatch na develop | o usuário não quer a versão develop (memória 06/11) |
| Retenção/expurgo | P3, como no squad |
| Mascarar PII nos prompts | conteúdo é do próprio tenant; registrado como risco |
| Expor `Content-Disposition` no CORS do gateway | pendência já conhecida do squad; front usa nome de fallback |

---

## P1: Gravar cada chamada à LLM ⭐ MVP

1. **PRL-01** Toda ida à rede do `OpenAILLMClient` (chat, structured via chat, structured via
   Responses API, `LiteLLMHttpClient`) SHALL gravar uma linha em `personas.llm_call` com: `id`,
   `tenant_id`, `correlation_id`, `operation`, `purpose`, `model`, `input` (mensagens, JSONB,
   na ordem), `prompt` (texto exato, RL-22 do squad), `request_meta` (modo: chat/json/structured,
   schema pedido), `output` (texto ou JSON), `status='ok'`, `input_tokens`, `output_tokens`,
   `latency_ms`, `user_id`, `user_name`, `grupo_id`, `persona_id`, `created_at` (UTC).
   Cada tentativa (retry, fallback JSON) é uma linha.
2. **PRL-02** Falha do provedor → linha com `status='error'`, `error` = `"Classe: mensagem"`
   (cortada em 500), `output` nulo; a exceção original SHALL subir inalterada.
3. **PRL-03** Falha da gravação SHALL ser fail-open: a chamada segue e sai o warning
   `llm_call_log_failed` sem conteúdo.
4. **PRL-04** Grava **sempre**, sem flag nem condição (paridade CLS). Sem contexto de geração
   (`generation_usage_scope`) → grava com `tenant_id='unscoped'`, nunca descarta.
5. **PRL-05** A gravação SHALL rodar fora do caminho crítico (task agendada, sessão de banco
   própria e curta), drenada no shutdown do app.
6. **PRL-06** Vale para todas as operações de `OPERACOES_CONHECIDAS` (inclui `quali_*`).

## P1: Motivo legível

1. **PRL-07** `purpose` = `"<descrição da operação> — <detalhe>"`; descrição de um catálogo fixo
   por operação (todas de `OPERACOES_CONHECIDAS`, teste exige cobertura); detalhe do ponto de
   chamada quando houver (ex.: `persona 2/5 · Ana Souza`). Sem detalhe → só a descrição;
   operação fora do catálogo → `"Chamada <operation>"`.

## P1: Ligação ao grupo e ao usuário

1. **PRL-08** `user_name` SHALL vir do `x-user-name` (rotas autenticadas) e, nos streams por
   ticket, do payload do ticket gravado no `emitir` (o EventSource não manda header).
2. **PRL-09** `grupo_id` SHALL ser gravado quando a geração conhece o grupo (`grupo_id` do
   payload em `gerar`, `gerar-direto`, ticket).
3. **PRL-10** `persona_id` SHALL ser gravado nas chamadas do worker por persona (o id da persona
   passa a ser gerado no início do worker, não só no salvamento).
4. **PRL-11** O relatório de um grupo SHALL reunir as chamadas `persona_*` com
   `grupo_id = <grupo>` **ou** `persona_id` de uma persona que hoje está no grupo (cobre preview
   confirmado e personas movidas por `bulk-grupo`).
5. **PRL-12** Atributos sugeridos (`persona_attributes`, feitos antes de o grupo existir) SHALL
   entrar quando houver chamada do mesmo `tenant_id` e `user_id` até 24 h antes da primeira
   chamada do grupo (a mais recente; sem match → "não registrada").

## P1: Relatório Markdown

1. **PRL-13** `uv run python -m scripts.llm_usage_report --grupo <id>` SHALL ler só por
   `DATABASE_URL` e escrever o Markdown no **stdout**; erro e grupo sem chamadas → stderr,
   código ≠ 0, stdout vazio.
2. **PRL-14** Conteúdo (template do squad, adaptado): cabeçalho (grupo, cliente, usuário,
   período), briefing do grupo (descrição), resumo por etapa da jornada (etapas sem LLM
   marcadas), resumo por tipo de chamada, **resumo por persona**, índice com âncoras e linha do
   tempo com, por chamada: campos, **prompt enviado aberto** e **resposta aberta**, e "Como ler".
3. **PRL-15** Cercas de código com `max(4, maior sequência de crases + 1)`; horários em
   America/Sao_Paulo na leitura e ISO UTC no `created_at`; ordem estável `(created_at, id)`.

## P1: Exportação HTTP (só mjv-admin)

1. **PRL-16** `GET /personas/grupos/{grupo_id}/llm-report` → `200 text/markdown; charset=utf-8`
   com `Content-Disposition: attachment; filename="relatorio-llm-<AAAA-MM-DD>-<id curto>.md"`.
2. **PRL-17** Só `mjv-admin` (papel em `x-app-roles`); outro papel → 403.
3. **PRL-18** Grupo de outro tenant (tenant resolvido do request) ou inexistente → 404.
4. **PRL-19** Sem modelo/deployment: sem coluna nem campo "Modelo", erro reduzido à classe.
5. **PRL-20** Grupo sem chamadas → 404 "Relatório indisponível: este grupo não tem chamadas
   registradas."
6. **PRL-21** Uma só implementação: render puro + leitor SQL no pacote; o script é casca fina.

## P1: Front

1. **PRL-22** Item "Exportar relatório de LLM" no ⋮ do `PersonaCard`, **só mjv-admin**
   (escondido, não desabilitado).
2. **PRL-23** Clique → GET com token e `x-customer-id`, baixa o `.md` (nome do
   `Content-Disposition` ou `relatorio-llm-<id>.md`); não dispara duas vezes; erro → toast;
   404 → toast com o detalhe do backend.
3. **PRL-24** Testes unitários no padrão vizinho (`PersonaCard.test.tsx` + serviço).

## Edge cases

- Lentes/personas paralelas (`gerar-direto` roda workers concorrentes) → `created_at` empata;
  ordem `(created_at, id)`.
- `structured` cai no fallback JSON → as tentativas falhas viram `ERRO`, o fallback vira linha
  própria (`chat` com `json_mode`).
- Byte NUL no conteúdo → saneado antes do INSERT (Postgres rejeita `\u0000` em text/jsonb).
- Persona apagada depois → as chamadas com `grupo_id` continuam no relatório; as só com
  `persona_id` deixam de casar (aceito; documentado em "Como ler").

## Rastreabilidade

| ID | Story | Status |
| --- | --- | --- |
| PRL-01..06 | gravar chamada | Done |
| PRL-07 | motivo | Done |
| PRL-08..12 | ligação grupo/usuário | Done |
| PRL-13..15 | relatório Markdown | Done |
| PRL-16..21 | exportação HTTP | Done |
| PRL-22..24 | front | Done |

## Critérios de sucesso

- [ ] Gerar um grupo local (atributos → grupo → gerar-direto) produz linhas em
      `personas.llm_call` e o script imprime o relatório com todas as chamadas `persona_*`.
- [ ] Falha do banco de log não derruba nenhuma geração (teste).
- [ ] mjv-admin baixa o `.md` pelo ⋮ do card; outro papel não vê o item e recebe 403 na rota.

## Desvios na implementação (09/11)

- Leitor único `load(grupo_id, tenant_id)`; nomes das personas buscados pelos `persona_id` das chamadas.
- Script lê `DATABASE_URL` direto do ambiente (as settings podem vir do Secret).
- `created_at` vem da app (instante da resposta), não do `now()` do INSERT agendado.
- Sem retry do INSERT (fail-open com warning).
- `quali_*` gravadas sem `user_name`/grupo (fora do relatório do grupo).
- Lacuna: `persona_profiles` do `gerar-preview` não tem grupo nem persona → fica fora do relatório; do preview confirmado entram as 5 chamadas por persona.
- Front: item só na visão em grade (`PersonaCard`), não no modo lista.
