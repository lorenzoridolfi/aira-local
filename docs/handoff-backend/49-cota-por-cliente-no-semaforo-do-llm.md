# 49. Proposta para a v2: cota por cliente no semáforo do LLM, no lugar da vaga por cliente

19/11/2026. **Proposta para a v2 do motor (`apps/api-ai-squad`), não pedido para agora.** A V1
segue como está na nota [48](48-pausa-fila-e-trava-da-sessao.md): uma sessão em andamento por
cliente, com a tolerância de 10 minutos na pausa e no gate. Esta nota registra por que essa regra
não é a proteção certa para o provedor de LLM, o que a substituiria e o que precisa ser medido
antes de ligar.

Caminhos do motor relativos a `apps/api-ai-squad/`.

## 1. Objetivo

- Sessões do mesmo cliente rodam **em paralelo**. O que limita cada cliente deixa de ser "uma
  sessão por vez" e passa a ser **quantas chamadas ao modelo ele faz ao mesmo tempo**.
- O limite global de chamadas continua existindo e continua sendo o que protege o provedor.
  Dentro dele, cada cliente tem uma **cota**: nenhum cliente ocupa o total sozinho.
- A fila por cliente deixa de ser o caso normal. Fica só como teto de segurança, alto e
  configurável.
- Tudo atrás de configuração, ligado só depois de um teste de carga (§6).

## 2. Ponto de partida na develop (conferido no código)

| Peça | Onde | O que faz hoje |
|---|---|---|
| Semáforo global de chamadas | `app/modules/orchestration/infrastructure/cache/llm_rate_limiter.py` (`RedisLlmRateLimiter`) | Semáforo distribuído num sorted set do Redis: cada permissão é um membro com a hora de expiração, e a aquisição é um script Lua numa chave só (limpa as vencidas, conta, adiciona). Antes dele, um `asyncio.Semaphore` por instância. Sem Redis (breaker aberto), só o limite local vale. |
| Chave do semáforo | `app/shared/infrastructure/cache/keys.py` (`KeyBuilder.llm_semaphore`) | `{prefixo}{llm}:semaphore`: uma chave para todas as instâncias e **todos os clientes** |
| Limite local, sem Redis | `app/modules/orchestration/infrastructure/llm/local_limiter.py` (`LocalLlmRateLimiter`) | `asyncio.Semaphore` com o mesmo limite, por instância |
| Porta | `app/modules/orchestration/application/ports/outbound/llm.py` (`LlmRateLimiter.slot()`) | `slot()` **sem argumento**: quem pede a permissão não diz de qual cliente é a chamada |
| Quem pede permissão | `application/engine/llm_calls.py` (`call_llm`), `application/use_cases/session_chat.py`, `application/use_cases/triage.py`, `app/bootstrap/admin_bridge.py`, `app/bootstrap/summary_bridge.py` | Toda chamada ao modelo: fases, entregável, chat, triagem, resumo de anexo, Studio |
| Composição | `app/bootstrap/container.py` | `RedisLlmRateLimiter(max_concurrency=settings.llm_max_concurrency, permit_ttl_seconds=…)`; a permissão vive `llm_timeout_seconds * (llm_max_retries + 1)` mais `LLM_PERMIT_MARGIN_SECONDS` (30 s) |
| Limites de concorrência | `app/bootstrap/settings.py` | `llm_max_concurrency` (`LLM_MAX_CONCURRENCY`, padrão 10): chamadas simultâneas no ambiente inteiro. `worker_max_concurrent_runs` (padrão 4): sessões que **uma instância** do worker executa ao mesmo tempo. `session_lens_concurrency` (padrão 4): lentes de uma fase em paralelo. `deliverable_wave_concurrency` (padrão 4): chamadas em paralelo na montagem do entregável. |
| Retentativa de 429 | `app/modules/orchestration/infrastructure/llm/retry.py` | Só o 429 é retentado, até `llm_max_retries` (padrão 3), respeitando `retry-after` |
| Chave do provedor | `app/bootstrap/settings.py` | `azure_openai_api_key` ou `azure_openai_secret_arn`, `litellm_api_key`, ou o segredo compartilhado `aws_secret_arn`: **uma credencial por ambiente**. Não há credencial, deployment nem limite por cliente. |
| Vaga por cliente no banco | índice único parcial `uq_orch_run_tenant_em_andamento` em `ai_crew.orch_run(tenant_id)` | Criado na `migrations/versions/20261027_v4_0016_fila_por_tenant.py` (`RUNNING`, `WAITING_HUMAN`), estendido na `20261116_v4_0019_run_paused.py` (mais `PAUSED`) e na `20261117_v4_0020_run_context.py` (mais `REWINDING`) |
| Vaga por cliente no worker | `app/modules/orchestration/infrastructure/persistence/lease.py` (`PostgresRunLeaseManager.claim`, `acquire` e `_takeable`) | `_takeable`: só a cabeça da fila do cliente (a `QUEUED` mais antiga) e só de cliente sem nada em `IN_PROGRESS_STATUSES` (`domain/run.py`). A violação do índice vira `[]` ou `False` com o log `run_claim_tenant_busy`. |
| Quem chama o `claim` | `app/modules/orchestration/application/engine/scheduler.py` (`_claim`) | A cada tique, pede até `worker_max_concurrent_runs` menos as sessões que já executa |
| Posição na fila | `app/modules/orchestration/infrastructure/persistence/repositories.py` (`queue_positions`) | Conta as sessões do cliente em andamento mais as `QUEUED` anteriores |
| Decisão | `docs/decisions.md`, AD-33 | No máximo uma run em andamento por tenant; limite por tenant configurável (N > 1) ficou em Deferred na spec `.specs/features/api-ai-squad-v4-fila-por-tenant/spec.md` |

O que **não bateu** com os nomes esperados:

- Não existe `worker_max_concurrency`. O campo é `worker_max_concurrent_runs`, e ele vale por
  instância do worker, não para o ambiente.
- O índice não foi tocado só na `v4_0016` e na `v4_0019`: a `v4_0020` também o recria, para
  incluir `REWINDING`.
- O enum `LlmProvider` da develop tem `azure_openai`, `litellm` e `fake`. O provedor Anthropic
  da nota 45 é spec, ainda não está no código desta branch. A conclusão é a mesma para qualquer
  um deles: a credencial é do ambiente.

## 3. Por que a vaga por cliente não protege o provedor

1. **O limite do provedor é do ambiente, não do cliente.** A credencial é uma só. Dez clientes
   com uma sessão cada somam no mesmo limite de requisições e de tokens por minuto. A vaga por
   cliente não impede esse cenário: ela limita cada cliente a uma sessão, e não o total.
2. **Um cliente sozinho com uma sessão não é o que estoura.** Uma sessão faz no máximo
   `session_lens_concurrency` chamadas em paralelo (4 por padrão), abaixo do teto global (10
   por padrão). O pico vem da soma dos clientes, e quem segura a soma é o semáforo global, que
   já existe e já funciona sem a vaga.
3. **A vaga limita sessões, não chamadas.** Chat, triagem, resumo de anexo e Studio pedem
   permissão ao mesmo semáforo sem criar run: a vaga por cliente nem os vê.
4. **A vaga cobra um preço de produto alto.** É ela que cria a fila dentro do time, a tolerância
   de 10 minutos, a perda da vez e todos os textos que explicam isso (nota 48 e a tabela de
   textos). Uma sessão pausada ou parada no gate não faz chamada nenhuma e mesmo assim bloqueia
   o colega.
5. **O que falta ao semáforo global é justiça.** Hoje ele é um total sem dono: um cliente com
   várias chamadas em paralelo poderia ocupar todas as permissões e atrasar os outros. Foi a vaga
   por cliente que, de lado, evitou isso até aqui. A cota por cliente resolve o mesmo problema no
   lugar certo.

## 4. A proposta

### 4.1 Cota por cliente dentro do semáforo global

- De um total global `G` (`LLM_MAX_CONCURRENCY`), cada cliente usa no máximo `K` permissões ao
  mesmo tempo (`LLM_TENANT_MAX_CONCURRENCY`, nome sugerido). Exemplo: `G = 10`, `K = 4`.
- Sessões do mesmo cliente rodam em paralelo e **dividem** a cota: duas sessões do cliente não
  fazem mais de `K` chamadas simultâneas somadas. O efeito para o time é "tudo anda, um pouco
  mais devagar", no lugar de "o segundo espera o primeiro terminar".
- `K` menor que `G` garante que um cliente nunca ocupa o total. Com muitos clientes ativos
  (`K` vezes o número de clientes maior que `G`), a disputa é pelo total, como hoje.

Como implementar, sem trocar a peça que existe:

- `LlmRateLimiter.slot()` passa a receber o cliente (`slot(tenant_id)`), ou o cliente vai por
  contexto. Todos os pontos de chamada da tabela da §2 já têm o cliente à mão (o run ou o
  `principal`). Chamadas sem cliente (rotinas internas) usam só o total.
- No `RedisLlmRateLimiter`, um segundo sorted set por cliente, na mesma hash tag: por exemplo
  `{prefixo}{llm}:semaphore:tenant:<id>`. A tag `{llm}` já existe na chave global, então as duas
  caem no mesmo slot do cluster e **um único script Lua** confere e adiciona nas duas: limpa as
  vencidas das duas, exige `ZCARD` do cliente menor que `K` e `ZCARD` global menor que `G`, e só
  então faz os dois `ZADD`. A liberação remove das duas.
- O `LocalLlmRateLimiter` e o caminho degradado do Redis (breaker aberto) ganham o mesmo corte
  por cliente em memória, para a cota valer também sem Redis, por instância.
- A espera hoje é por tentativa com recuo (`_acquire`), sem ordem de chegada. Para a v2 isso
  basta se `K` for menor que `G`; ordem estrita entre clientes só entra se o teste de carga
  mostrar um cliente passando fome.

### 4.2 O que muda no índice `uq_orch_run_tenant_em_andamento`

Duas saídas, à escolha do teste de carga:

- **Sai.** Sem teto de sessões por cliente; só a cota de chamadas limita.
- **Vira um teto `N` por cliente** (`TENANT_MAX_CONCURRENT_RUNS`, nome sugerido, por exemplo 3),
  como rede de segurança contra um cliente abrir dezenas de sessões.

Nos dois casos **o índice único parcial deixa de servir**: um índice único expressa "no máximo
uma linha", não "no máximo N". O teto passa a ser **contagem no `claim`**. Uma migration nova
remove o índice (a `downgrade` o recria e aborta se houver cliente com mais de uma sessão em
andamento, como o `upgrade` da `v4_0016` já faz com duplicatas).

### 4.3 O que muda no `claim`

Em `lease.py`:

- `_takeable`: o `NOT EXISTS` de sessão em andamento do cliente vira "a contagem de sessões em
  andamento do cliente é menor que `N`" (ou some, sem teto). A regra da cabeça da fila (a
  `QUEUED` mais antiga do cliente) continua valendo, e com ela um `claim` segue tomando no
  máximo uma sessão por cliente por instrução.
- O tratamento de `IntegrityError` (`_is_tenant_busy`, log `run_claim_tenant_busy`) sai junto
  com o índice.
- **Ponto de atenção**: hoje o índice é o invariante que fecha o que o snapshot não vê. Sem ele,
  a contagem é conferida dentro da instrução, e duas transições simultâneas que não passam pela
  cabeça da fila (retomar uma pausada, responder um gate) podem ultrapassar `N` por um instante.
  Duas saídas: aceitar o teto como aproximado, já que o limite duro é o semáforo de chamadas; ou
  serializar por cliente com uma linha de contagem travada por `FOR UPDATE`. Advisory lock segue
  fora (RDS Proxy, AD-33).
- `queue_positions` (em `repositories.py`) passa a contar só o que excede `N`: abaixo do teto, a
  posição é 0 e o status de tela é `running`.
- `worker_max_concurrent_runs` passa a ser o limite que mais se sente: com sessões em paralelo
  por cliente, é ele (vezes o número de instâncias) que decide quantas sessões o ambiente roda.
  Precisa ser dimensionado junto com `G`.

## 5. O que acontece com a fila, a pausa de 10 minutos e os textos

- **A fila por cliente deixa de ser o caso normal.** Ela só aparece quando o cliente bate no
  teto `N` (se ele existir) ou quando o ambiente inteiro está sem worker livre. Os frames
  `queue`, o status `queued` e o `queue_position` continuam no contrato, com o mesmo formato.
- **A tolerância de 10 minutos perde a razão de ser.** Uma sessão pausada ou no gate não segura
  permissão do semáforo (a permissão dura uma chamada), então pausar ou esperar a validação não
  custa nada a ninguém. `holds_slot`, `paused_at` e o tique que solta as vencidas (nota 48, §3.1
  e §3.11) ficam sem efeito abaixo do teto. Se `N` existir, a pergunta "a pausada conta para o
  teto?" precisa de resposta: a sugestão é que não conte.
- **Os textos.** Os avisos da home (H1 a H9), os motivos da fila (F, R, G2 a G5, B10 a B15) e a
  faixa da biblioteca passam a ser exceção. Vários afirmam "1 sessão em andamento" ou "a sessão
  à frente", no singular: com `N` maior que 1, precisam de revisão **na tabela de textos
  primeiro** (`docs/review/textos-pausa-e-fila.md`). O front já tem a versão de reserva de cada
  texto e esconde o aviso quando não há fila, então ligar a v2 não quebra a tela: ela só deixa
  de mostrar a fila.
- **O que aparece no lugar.** Com a cota dividida, uma sessão pode ficar mais lenta porque outra
  do mesmo cliente está rodando. Se o teste de carga mostrar que isso se sente, é assunto de
  texto novo ("o squad divide a capacidade com outra sessão do seu time"), a decidir depois.

## 6. O teste de carga antes de ligar

A v2 só liga com números. Tudo atrás de configuração: com `LLM_TENANT_MAX_CONCURRENCY` ausente e
`TENANT_MAX_CONCURRENT_RUNS = 1`, o motor se comporta exatamente como na V1, e o índice só sai
depois que o teste aprovar.

Cenários, contra o provedor real em homologação:

| Cenário | O que mostra |
|---|---|
| Linha de base: V1, um cliente, uma sessão | a referência de latência e de 429 |
| Um cliente com 2, 3 e 4 sessões em paralelo | quanto cada sessão atrasa ao dividir a cota `K` |
| Vários clientes, uma sessão cada, até passar de `G` | se o total global segura o provedor |
| Um cliente pesado (4 sessões) contra vários leves (1 sessão) | justiça: o pesado não pode atrasar os leves além da cota |
| Sessões rodando com chat e triagem ao mesmo tempo | se o chat fica responsivo com a cota ocupada pelas fases |
| Redis indisponível | o comportamento só com o limite local |

O que medir:

- **429 do provedor**: quantidade, por minuto e por modelo, e quantas retentativas esgotaram
  (`retry.py`). Hoje a retentativa esconde o 429 que deu certo depois: o teste precisa contá-los.
- **Latência por fase**: mediana e p95 de cada fase e do entregável, contra a linha de base. O
  log de chamadas (`ai_crew.orch_llm_call`, AD-28) já guarda `latency_ms` por chamada e por
  sessão.
- **Espera no semáforo**: tempo entre pedir e receber a permissão, por cliente. Não é medido
  hoje: precisa de uma métrica nova no `_acquire`.
- **Justiça entre clientes**: fatia das permissões por cliente sob disputa, tempo até a primeira
  fase e tempo total de sessão do cliente leve com e sem o cliente pesado ao lado.
- **Tokens por minuto**: o semáforo conta chamadas, e o provedor também limita tokens. Conferir
  se, com `G` e `K` escolhidos, o consumo fica abaixo do limite de tokens da credencial.
- **Custo**: o total por sessão não deve mudar; conferir pelo ledger.

Critério para ligar: nenhum 429 esgotando retentativa nos cenários previstos, p95 por fase do
cliente leve dentro de uma margem combinada sobre a linha de base, e nenhum cliente sem
permissão por mais do que a duração de uma chamada.

## 7. Riscos

- **Limite de tokens, não só de chamadas.** A cota de concorrência não impede estourar tokens
  por minuto com prompts grandes. Se o teste mostrar isso, a cota precisa de um segundo eixo.
- **Permissão presa.** A permissão vive até `llm_timeout_seconds * (llm_max_retries + 1)` mais a
  margem. Uma instância que cai segurando permissões de um cliente tira a cota dele por alguns
  minutos, mais sentido com `K` pequeno do que com o total global.
- **Sem Redis, a cota é por instância.** Com várias instâncias e o breaker aberto, o total real
  é o limite local vezes o número de instâncias, como já acontece hoje com o total.
- **O teto `N` sem índice é aproximado**, a menos que se serialize por cliente (§4.3).
- **Mais sessões em paralelo, mais worker.** `worker_max_concurrent_runs` e o número de
  instâncias viram o gargalo, e a fila que some por cliente pode reaparecer como fila do
  ambiente.
- **Custo e orçamento.** Sessões em paralelo gastam o mesmo por sessão, mas mais rápido. O
  orçamento de homologação e o de cada ambiente precisam acompanhar.
- **A trava da sessão segue necessária.** Paralelismo por cliente não muda a regra de uma pessoa
  por sessão aberta (nota 48, §3.7).

## 8. O que não muda

- Rotas, corpos e frames: `status`, `queue_position`, frames `queue` e `pause` seguem com o mesmo
  formato. O front não precisa de versão nova para a v2 ligar.
- Pausar, retomar, encerrar e o gate: mesmos gestos, mesmos status (`PAUSED`, `WAITING_HUMAN`,
  `CANCELLED`).
- O total global (`LLM_MAX_CONCURRENCY`) e a credencial única por ambiente.
- O lease no Postgres, a regra da cabeça da fila e a recuperação de lease vencido.
- Os pedidos A e B da nota 48: valem para a V1 e continuam úteis na v2 (o nome de quem criou a
  sessão serve à biblioteca com ou sem fila).

## 9. Decisões a registrar se a proposta for aceita

- Emenda à AD-33: de "no máximo uma run em andamento por tenant" para "cota de chamadas por
  tenant no semáforo do LLM, com teto opcional de N runs", com a remoção do índice
  `uq_orch_run_tenant_em_andamento`.
- O item "Limite por tenant configurável, para N > 1", hoje em Deferred na spec da fila por
  tenant, passa a ter dono.
- Os valores de `G`, `K` e `N` por ambiente, com o relatório do teste de carga que os justifica.
