# 45. O provedor Anthropic no motor e a avaliação de qualidade

03/11/2026. Spec de backend para o `apps/api-ai-squad` (v4) sobre a develop. Duas peças que
andam juntas: o motor passa a falar com a Claude API (`LLM_PROVIDER=anthropic`, Claude
Sonnet 5.5 nos dois papéis), e ganha um roteiro de avaliação de qualidade que roda sessões de
referência contra a API de pé, fixa uma linha de base e acusa regressão. A nota de produto é
`docs/vault/10-entidades/avaliacao-de-qualidade.md`.

Caminhos do motor relativos a `apps/api-ai-squad/`.

## 1. Objetivo

- Quem opera o motor pode trocar o modelo da sessão para o Claude Sonnet 5.5 só por
  variável de ambiente, sem tocar em prompt, rota ou banco. A sala, o chat e o entregável
  funcionam igual; o custo entra no ledger com `provider=anthropic`.
- Quem mexe no motor ou no acervo tem uma régua: roda sempre os mesmos pares squad x
  desafio, guarda as medidas (desfecho, fases degradadas, veredito do juiz, afirmações sem
  lastro, roteiro de chat, custo) e o script sai 1 quando algo piorou em relação à base.
- O script estima o custo de uma rodada com modelo real antes de gastar.

## 2. Ponto de partida na develop

O que já existe e será estendido:

| Peça | Onde | O que faz hoje |
|---|---|---|
| Enum do provedor | `app/bootstrap/settings.py` (`LlmProvider`: `azure_openai`, `litellm`, `fake`) | `LLM_PROVIDER`; `azure` é normalizado para `azure_openai` |
| Validação por provedor | `settings.py` (`_llm_errors`, `_litellm_errors`, `_usage_errors`) | erro de boot quando falta configuração; `_usage_errors` já exige `API_APP_URL`/`API_APP_INTERNAL_URL` para todo provedor que não é `fake` |
| Campos que o provedor novo reaproveita | `settings.py` | `orchestrator_reasoning_effort`, `participant_reasoning_effort`, `llm_timeout_seconds` (120), `llm_max_retries` (3), `model_pricing` (`MODEL_PRICING`, `ModelPrice`), `llm_model` (`LLM_MODEL`), `log_llm_payloads` |
| Composição | `app/bootstrap/container.py` (`_llm`, `_azure_openai`, `_price_table`, `_required`, `USAGE_PROVIDER`, `_with_usage`) | escolhe o gateway, embrulha no ledger (`UsageReportingLlmGateway`) e no log de chamadas (`CallLoggingLlmGateway`, sempre) |
| Fábrica | `app/modules/orchestration/infrastructure/llm/factory.py` (`build_llm_gateway`) | `azure_openai`, `litellm`, `fake`; recebe valores puros, nunca `Settings` |
| Porta | `app/modules/orchestration/application/ports/outbound/llm.py` | `LlmGateway`, `LlmRequest` (`call_role`, `messages`, `response_format`, `tools`, `model_id`, `max_output_tokens`, `tool_choice: "auto" \| "required"`), `LlmResult`, `LlmCallRole`, `LlmError`, `LlmTerminalError`, `LlmTimeoutError` |
| Roteamento por papel | `infrastructure/llm/routing.py` (`DECIDING_ROLES`) | orquestrador/authoring/triagem no modelo do orquestrador; participante no dele; modelo nomeado em `LLM_MODEL` |
| Queda de `tool_choice` | `infrastructure/llm/retry.py` (`rejected_tool_choice`) | provedor que recusa `required` é chamado de novo em `auto` |
| Preço | `infrastructure/llm/pricing.py` (`PriceTable`, `TokenPrice`) | custo por modelo a partir do `MODEL_PRICING` |
| Leitura do consumo | `app/modules/orchestration/infrastructure/persistence/llm_usage_report.py` (`SqlLlmUsageReportReader.load(run_id, tenant_id, unscoped)`) e `scripts/llm_usage_report.py` | lê `orch_llm_call` por sessão; só `DATABASE_URL` do ambiente |
| Rotas que a avaliação usa | `interfaces/http/compat_session_run_router.py` | `POST /squad/v1/session`, `GET /squad/v1/session/{id}` (com `artifacts[].phase_ok`, `contributors_ok/total` e `deliverable`), `POST …/{id}/approve`, `POST …/{id}/cancel` |
| Verificação do entregável | `application/engine/deliverable/service.py` | grava `deliverable.data.verificacao` e `panel_ok`/`panel_total` |
| Scripts e testes de script | `scripts/`, `tests/unit/scripts/test_llm_usage_report.py` | o `Makefile` roda `mypy --strict app tests/fakes scripts` |
| Docker local | `docker-compose.yml` (serviço `api`, porta 5804, `LLM_PROVIDER: fake`) | só o fake |
| Contratos de import | `pyproject.toml` (`[[tool.importlinter.contracts]]`) | `openai`, `httpx` etc. proibidos na camada de aplicação/domínio |

O que **não** existe ainda: o valor `anthropic` no enum, os quatro campos `ANTHROPIC_*`, o
adaptador `infrastructure/llm/anthropic_gateway.py`, a dependência `anthropic`, o
`docker-compose.anthropic.yml`, o `scripts/avaliacao_qualidade.py` e seus testes.

Duas rotas que o harness consome também não estão na develop e são definidas por outras
frentes: `GET /squad/v1/processes` (a lista de fichas publicadas, consumida pelo Studio em
`apps/web/src/features/aira-squad/studio/lib/use-processos-do-banco.ts`) e
`POST /squad/studio/squads/{slug}/rehearse-chat-script` (o ensaio do roteiro, nota 41). O
harness funciona sem elas (ver R-A9 e R-A10).

## 3. Contrato com o front

**Nenhuma rota nova nem alterada.** O front não sabe qual provedor está por trás: as rotas
de sessão, chat, Studio e entregável respondem com as mesmas formas. O `apps/web` não tem
nenhuma referência a `LLM_PROVIDER` ou ao modelo (o `settings-mock-data.ts` que cita Claude
é mock de tela, não consome o motor).

O contrato desta frente é de **configuração**:

| Variável | Tipo | Default | Efeito |
|---|---|---|---|
| `LLM_PROVIDER` | enum | `azure_openai` | ganha o valor `anthropic` |
| `ANTHROPIC_API_KEY` | segredo (`SecretStr`) | vazio | obrigatória com `anthropic`; nunca aparece em `repr`/log |
| `ANTHROPIC_ORCHESTRATOR_MODEL` | str | `claude-sonnet-5-5` | modelo dos papéis que decidem e das saídas do run |
| `ANTHROPIC_PARTICIPANT_MODEL` | str | `claude-sonnet-5-5` | modelo das lentes/participantes |
| `ANTHROPIC_MIN_OUTPUT_TOKENS` | int `>= 1` | `8000` | piso do `max_tokens` (o raciocínio adaptativo conta nele) |
| `ORCHESTRATOR_REASONING_EFFORT` / `PARTICIPANT_REASONING_EFFORT` | str | vazio | já existem; com `anthropic` viram `output_config.effort` |
| `LLM_TIMEOUT_SECONDS` / `LLM_MAX_RETRIES` | float / int | 120 / 3 | já existem; vão para o cliente do SDK |
| `LLM_MODEL` | str | vazio | já existe; modelo de um `model_id` nomeado pelo squad (o juiz) |
| `MODEL_PRICING` | JSON | `{}` | precisa ter a chave do modelo Claude, senão o custo sai zero |
| `API_APP_URL` / `API_APP_INTERNAL_URL` | URL | sem default | já obrigatória para todo provedor real (ledger) |

Exemplo de `MODEL_PRICING` com o preço que a rodada de base usou (confira a tabela vigente
antes de produção):

```json
{"claude-sonnet-5-5": {"input_per_million": 2, "cached_input_per_million": 0.2, "output_per_million": 10}}
```

**Quando falta a chave:** com `LLM_PROVIDER=anthropic` e sem `ANTHROPIC_API_KEY`, o
`Settings` falha na validação com a mensagem `LLM_PROVIDER=anthropic requires
ANTHROPIC_API_KEY` e o serviço não sobe (mesmo comportamento das outras validações de
provedor). A fábrica também recusa (`ValueError` que cita `anthropic`) se for chamada sem
configuração ou sem chave.

**Chave inválida ou sem crédito em runtime:** a chamada vira `LlmTerminalError`, que o
motor já trata como falha terminal do run (a sessão vai a `error`, sem repetir). Para o
front é o mesmo `error` de sessão de qualquer provedor.

## 4. Modelo de dados e migrations

**Sem migration.** Nada novo no banco. O ledger e o `orch_llm_call` já guardam o
`provider` como texto: o valor novo é `anthropic`. A head continua onde a ordem global
deixar; esta frente não entra na cadeia alembic.

A avaliação de qualidade grava em disco, não no banco: `.tasks/avaliacao-de-qualidade-v4/rodadas/`
na **raiz do monorepo** (não dentro do app), uma pasta por rodada (`AAAAMMDD-HHMMSS`, UTC),
um JSON por sessão (`<squad>-d<idx>-<session_id>.json`) e `linha-de-base.json` ao lado das
pastas. `.tasks/` fica fora do git.

## 5. Regras de comportamento

### 5.1 O adaptador Anthropic

Classe `AnthropicLlmGateway` em `infrastructure/llm/anthropic_gateway.py`, com uma
`AnthropicConfig` congelada (`orchestrator_model`, `participant_model`,
`orchestrator_effort`, `participant_effort`, `timeout_seconds`, `max_retries`,
`named_model`, `min_output_tokens`, `log_payloads`). Cliente `anthropic.AsyncAnthropic`
com `api_key`, `max_retries` e `timeout`; aceita `http_client` e `base_url` injetados para
teste. Tem `aclose()`, registrada nos `closers` do container. Nada do SDK sai do módulo.

- **R1. Roteamento.** `resolve_deployment(request)`: papel em `DECIDING_ROLES` → modelo do
  orquestrador; `PARTICIPANT` → modelo do participante; sem `model_id` → orquestrador; com
  `model_id` → `named_model` (o `LLM_MODEL`) ou o próprio `model_id`. Mesma tabela do
  `routing.py`, sobre nomes de modelo.
- **R2. Esforço.** O esforço do papel (participante usa `participant_effort`, todo o resto
  `orchestrator_effort`) vira `output_config.effort` pela tabela
  `minimal→low`, `none→low`, `low`, `medium`, `high`, `xhigh`, `max`. Vazio ou valor fora da
  tabela: não manda `effort`.
- **R3. Saída estruturada.** Com `response_format`, manda
  `output_config.format = {"type": "json_schema", "schema": <schema>}`. A resposta é o JSON do
  texto concatenado dos blocos `text`; precisa ser objeto. JSON inválido ou não-objeto →
  `LlmError`.
- **R4. Texto livre.** Sem `response_format`, `LlmResult.text` é a concatenação dos blocos
  `text`; blocos de raciocínio ficam fora.
- **R5. Nunca `temperature`.** O modelo recusa valores fora do padrão; o adaptador não manda
  nenhum parâmetro de amostragem.
- **R6. `max_tokens`.** `max(request.max_output_tokens or 16000, min_output_tokens)`. O
  piso existe porque os tetos do motor foram medidos para GPT-5.x e o raciocínio adaptativo
  consome do mesmo orçamento; o custo é o que o modelo escreve, não o teto.
- **R7. Mensagens.** Mensagens `system` juntam-se (separadas por linha em branco) no
  parâmetro `system`. As demais viram turnos `user`/`assistant`; turnos seguidos do mesmo
  papel se fundem (os resultados de ferramenta de um turno vão numa única mensagem `user`).
  Mensagem sem conteúdo é pulada.
- **R8. Ferramentas.** Cada `LlmTool` vai como `{name, description, input_schema, strict:
  true}`. `tool_choice` **nunca** é enviado: o Sonnet 5.5 recusa `any`/`tool` com 400, e a
  porta já admite que `required` caia em `auto`. As chamadas voltam como `ToolCall(id, name,
  arguments)`; `input` que não é objeto → `LlmError`.
- **R9. Raciocínio do turno de ferramenta.** Quando a resposta tem `tool_use`, o adaptador
  guarda todos os blocos daquela resposta (raciocínio incluído) pela id da primeira chamada,
  num LRU em memória de 512 turnos. Quando o motor repete esse turno no histórico, os
  blocos guardados voltam intactos (a API exige o raciocínio inalterado). Sem o turno no
  LRU (processo reiniciado, outra task), o turno é remontado do texto e das chamadas.
- **R10. Histórico com ferramenta numa chamada sem ferramentas.** Se a requisição não
  declara `tools` (a última rodada da lente tira as ferramentas), a API recusa blocos
  `tool_use`/`tool_result`: o turno do assistente vira texto
  (`[ferramenta <nome> chamada com <args JSON>]`) e o resultado vira texto
  (`[resultado da ferramenta]\n<conteúdo>`).
- **R11. Parada.** `stop_reason == "refusal"` → `LlmError` ("refused"). `max_tokens` com
  saída estruturada → `LlmError` (resposta cortada). `max_tokens` em texto livre sem nenhum
  texto → `LlmError`; com texto, devolve o que veio.
- **R12. Uso e custo.** `input_tokens` = não cacheados + lidos do cache + escritos no
  cache; `cached_tokens` = lidos do cache; `output_tokens` como vem. Custo pela `PriceTable`
  com o nome do modelo resolvido. `LlmResult` leva `deployment` (o modelo), `usage`,
  `latency_ms` e `provider_response_id`.
- **R13. Erros.** O SDK repete sozinho 408/409/429/5xx e falha de conexão (`max_retries`).
  Depois disso: HTTP 401/403, ou texto do erro com `credit balance is too low`, `billing` ou
  `authentication_error` → `LlmTerminalError`; timeout → `LlmTimeoutError`; outro status →
  `LlmError("provider returned HTTP <status>")`, com o detalhe (cortado em 1000 caracteres)
  só no log do servidor; conexão → `LlmError`.
- **R14. Observabilidade.** Span OpenTelemetry `chat <modelo>` (`gen_ai.system=anthropic`,
  `gen_ai.request.model`, tokens, `aira.llm.cost_usd`); log `llm_call_completed` com papel,
  tokens, custo, latência e número de chamadas de ferramenta; `llm_call_failed` em erro. Com
  `LOG_LLM_PAYLOADS` (só local/dev), `llm_payload` em debug.
- **R15. Composição.** No `container.py`, `_anthropic(settings, resources)` monta a config a
  partir dos campos da §3 e passa por `build_llm_gateway("anthropic", anthropic=…,
  anthropic_key=…, pricing=_price_table(settings))`. O gateway passa pelo ledger e pelo log de
  chamadas como os outros. `USAGE_PROVIDER[LlmProvider.ANTHROPIC] = "anthropic"`.

### 5.2 A avaliação de qualidade (`scripts/avaliacao_qualidade.py`)

Script de linha de comando, `uv run python -m scripts.avaliacao_qualidade <comando>`, com
quatro subcomandos. Não mede qualidade absoluta: pega o que piora entre duas rodadas, usando
os juízes que o produto já tem (a verificação do entregável e o ensaio do roteiro de chat).

- **R-A1. Conjunto de referência.** Um dicionário fixo no script, de 1 a 2 desafios por
  squad: `opportunity-committee` (2: Open Finance/Pix Automático no crédito a PMEs; erro de
  classe de bônus na cotação de seguro auto), `simulacao-de-impactos` (2: teto do rotativo do
  cartão; cartão único de benefícios para PMEs), `exemplo-comite` (1: o mesmo do Open
  Finance). Desafios reais e anonimizados, sem cliente, produto nem área. Trocar um desafio
  invalida a base daquele par.
- **R-A2. `rodar`.** Argumentos: `--base-url` (obrigatório), `--token` (ou `AIRA_JWT`;
  obrigatório), `--customer` (`x-customer-id`, para usuário MJV), `--squad`, `--desafio`
  (índice), `--n` (repetições, default 1), `--teto-s` (default 1800), `--precos` (JSON
  `{input_per_million, output_per_million}`), `--sem-fichas`. Lê as fichas em
  `GET /squad/v1/processes` (salvo `--sem-fichas`) e só roda squads publicados ali. Para cada
  par e repetição: `POST /squad/v1/session` com `{challenge, squad}`; acompanha
  `GET /squad/v1/session/{id}` a cada 5 s; em `awaiting` aprova sem ajuste
  (`POST …/approve` com `{}`); passou do teto, `POST …/cancel` e lê de novo depois de 10 s.
  Terminais: `done`, `error`, `interrupted`. Grava um JSON por sessão e imprime uma linha
  de resumo (status, tempo, veredito, degradadas, sem lastro, custo).
- **R-A3. Medidas do detalhe** (função pura sobre o JSON do detalhe): `status`, `erro`,
  `fases_fechadas` (`len(artifacts)`), `fases_degradadas` (ids das fases com
  `phase_ok == false` ou `contributors_ok < contributors_total`), `entregavel_presente`,
  `entregavel_degradado`, `panel_ok`, `panel_total`, `veredito`
  (`deliverable.data.verificacao.veredito`), `dimensoes_em_falha` (dimensões com status
  `falha` ou `ressalva`), `itens_alta` (itens de severidade `alta`), `claims_sem_lastro`
  (suporte `sem-lastro`), `claims_total`. Detalhe sem `deliverable` mede vazio, sem quebrar.
- **R-A4. Ensaio do roteiro.** Só com sessão `done` e se a ficha tem `chat_script`: manda
  até 4 linhas a `POST /squad/studio/squads/{slug}/rehearse-chat-script` com
  `{session_id, linhas: [{momento, fase, mensagem, esperado}]}` (o momento `entregue` da
  ficha vai como `entrega`). Mede `roteiro_linhas`, `roteiro_atende` (linhas com
  `atende: true`) e guarda `roteiro` (por linha: `momento`, `mensagem`, `destino`, `atende`,
  `motivo`, `resposta` cortada em 1200 caracteres), para ler concordância entre repetições.
  Erro HTTP no ensaio vira `{erro, linhas: []}` e não derruba a rodada. Aceita a lista em
  `linhas` ou em `resultados`.
- **R-A5. Consumo.** Com `DATABASE_URL` no ambiente, lê `orch_llm_call` da sessão pelo
  `SqlLlmUsageReportReader` (`unscoped=True`, import tardio para que `estimar` e `comparar`
  não carreguem o app). O `orch_llm_call` **não guarda custo**: o custo é calculado pelos
  tokens de cada chamada ao preço do `--precos` (`chamadas`, `tokens_entrada`,
  `tokens_saida`, `custo_usd` com 6 casas). Sem `DATABASE_URL` ou sessão sem chamadas: sem
  essas chaves.
- **R-A6. Agregado pelo pior caso** por `squad#d<idx>`: `n`, `sessoes`, pior `status`
  (`done < interrupted < error`; desconhecido conta como `error`), máximo de fases
  degradadas, `entregavel_degradado` se alguma degradou, `entregavel_ausente` se alguma
  sessão **`done`** veio sem entregável (a que falhou não conta), pior veredito
  (`pass < pass-com-ressalvas < fail`; desconhecido conta como `fail`; ausente como `pass`),
  máximos de `itens_alta`, `claims_sem_lastro`, falhas do roteiro
  (`roteiro_linhas - roteiro_atende`), custo e tempo. A base tolera o que já aconteceu uma vez.
- **R-A7. `linha-de-base`.** A rodada mais recente (última pasta em ordem) vira
  `linha-de-base.json` = `{rodada, agregado}`. Sem rodada: sai com mensagem.
- **R-A8. `comparar`.** Compara a rodada mais recente com a base; regressão é: par sem base,
  desfecho pior, mais fases degradadas, entregável passou a degradar, sessão concluída sem
  entregável onde a base tinha, veredito pior, mais itens altos, mais afirmações sem
  lastro, mais linhas do roteiro que não atendem. **Custo e tempo não reprovam.** Imprime
  uma linha por achado e sai com código 1; sem achado, sai 0. Sem base: sai com mensagem.
- **R-A9. `estimar`.** Conta as chamadas pela forma do squad (`--ficha` com o JSON da ficha,
  ou o perfil do comitê de 5 fases: enquadrar, divergir com 2 lentes, debate com 2 assentos
  e 2 rodadas, convergir com todos, síntese) e precifica com premissas de tokens por tipo de
  chamada. Topologia: `frame-challenge` = 1 enquadramento; `synthesis` = 1 síntese;
  `round-robin` = assentos x rodadas turnos + 1 consolidação; demais = 1 lente por assento + 1
  consolidação (`["all"]` conta 4 assentos); entregável de 8 seções (x2 com reparo), juiz
  (2 com reparo), 1 lastro, roteiro de 6 linhas x2. Premissas (entrada/saída):
  enquadramento 2500/1000, lente 3500/1400, turno 4500/1100, consolidação 6000/1500, síntese
  8000/2000, seção 6000/800, juiz 10000/1500, lastro 8000/1000, linha do roteiro 8000/600.
  Preço padrão de referência: US$ 2,50 entrada e US$ 15,00 saída por milhão; `--precos`
  troca. Imprime o custo por sessão, a contagem e o total de `--sessoes` (default 12) com
  margem 2x. O comitê sai em torno de US$ 1,38 por sessão no preço padrão.
- **R-A10. Dependências de outras frentes.** Sem `GET /squad/v1/processes` (ou sem
  `mjv-admin`), use `--sem-fichas`: roda todos os squads do dicionário e pula o ensaio. Sem
  a rota de ensaio, o registro sai com `roteiro_linhas = 0`.
- **R-A11. Com o fake** a rodada custa zero e prova o caminho (rotas, consumo, comparação);
  o juiz falso aprova tudo, então a base útil é a de um modelo real.

### 5.3 Correções que a rodada de base com o Sonnet 5.5 implica

Rodada de 5 sessões do `exemplo-comite` na v4 local (todas `done`, ~69 s e ~US$ 0,18 cada).
Cada achado vai para a frente dona do comportamento:

| Achado | Correção | Frente |
|---|---|---|
| O harness lia custo US$ 0,00 | custo pelos tokens x `--precos` (R-A5) | **45** (esta) |
| Sessão concluída sem entregável contava como `pass` | `entregavel_presente` e `entregavel_ausente` como regressão (R-A3, R-A6) | **45** |
| Não dava para ler concordância entre repetições | o registro guarda resposta, destino e motivo de cada linha do ensaio (R-A4) | **45** |
| A linha de gate "considere também…" do roteiro falhava 2 em 5: o ensaio respondia tudo pelo Q&A, que nunca aceita contexto | o ensaio classifica cada linha no momento dela (`gate` na fase da linha; `entrega` como entregue) e responde como a sala responderia ao destino, sem aplicar o efeito; só a pergunta vai ao Q&A; cada linha do resultado ganha `destino` | **41** (roteiro e ensaio) |
| "Refaça considerando só clientes MEI" saía como `ajuste_premissa` | o prompt do classificador define premissa como fato de partida errado (cliente, desafio, situação do pedido); restringir ou redirecionar a análise no mesmo desafio é `ajuste_conteudo` | **43** (classificador do chat) |
| A proposta de refazer desde a fase 1 dizia "nada do que foi feito fica", que soa como perda | o texto do servidor passa a ser "todas as fases rodam de novo, e esta versão fica no histórico" | **43** (proposta de refazer). Obs.: o front (`apps/web/src/features/aira-squad/components/ProposalChatCard.tsx`) ainda escreve a frase antiga por conta própria |
| A recomendação de topo do entregável muda entre sessões (o tema converge) | não corrigido; decisão de produto. A medida de concordância fica para depois | **39/40** (entregável), fora do escopo aqui |

## 6. Decisões de arquitetura a registrar

Registrar em `apps/api-ai-squad/docs/decisions.md` ao implementar (próximo número livre):

- **Provedor Claude pelo SDK oficial.** `LLM_PROVIDER=anthropic` fala com a Claude API pelo
  pacote `anthropic`, com o Claude Sonnet 5.5 nos dois papéis por default. Esquema estrito em
  `output_config.format`; ferramentas `strict` sem forçar a escolha; nunca `temperature`;
  esforço em `output_config.effort`; piso de `max_tokens`; raciocínio do turno de ferramenta
  devolvido intacto (LRU em memória, remontagem depois de reiniciar); turno de ferramenta
  vira texto quando a requisição não declara ferramentas; 401/403/sem crédito terminais.
  Ledger com `provider=anthropic`; entrada = não cacheada + lida + escrita no cache.
  **Descartado:** o LiteLLM como ponte. A 1.81.15 traduz o esquema estrito numa ferramenta
  forçada, o `required` em `any` e o esforço num orçamento fixo de raciocínio, os três
  recusados pelo modelo. Sem migration.
- **Avaliação de qualidade por regressão, não por nota.** Pares fixos squad x desafio, base
  pelo pior caso, regressão só em qualidade (custo e tempo informam). Os juízes são os do
  produto (verificação do entregável e ensaio do roteiro), não um terceiro. Fora da CI por
  decisão: custa dinheiro e demora. Saída em `.tasks/` da raiz, fora do git.
- **Fronteira do SDK.** Sugestão ao implementar: incluir `anthropic` nos `forbidden_modules`
  do contrato "application layer" do import-linter, ao lado de `openai`, para que o SDK só
  apareça em `orchestration.infrastructure.llm`.

`docs/deploy.md` do motor: a linha de `API_APP_URL` passa a citar `anthropic` entre os
provedores que exigem o ledger, e entra uma linha para `ANTHROPIC_API_KEY` (secreto) e os
modelos. `docs/schema-mapping.md` não muda.

## 7. Critérios de aceite

Adaptador (com o HTTP do SDK interceptado, sem rede):

- [ ] Dado `response_format`, quando completa, então o corpo leva `output_config.format`
  com o esquema, nenhum `temperature`, e o resultado é o objeto decodificado.
- [ ] Dado texto livre com bloco de raciocínio, então `text` é só o texto.
- [ ] Dado papel participante, então vai o modelo e o esforço do participante.
- [ ] Dado `tools` e `tool_choice="required"`, então as ferramentas vão `strict: true` e o
  corpo não tem `tool_choice`.
- [ ] Dado um turno de ferramenta já respondido, quando o motor o repete, então os blocos
  voltam iguais (raciocínio incluído) e os resultados das ferramentas vão numa só mensagem
  `user`.
- [ ] Dada uma chamada sem ferramentas depois de um turno de ferramenta, então o corpo não
  tem `tools`, todo bloco é `text`, o nome e o resultado da ferramenta aparecem no texto e os
  papéis alternam `user, assistant, user`.
- [ ] Dado 401 `authentication_error`, 403 `permission_error` ou 400 "credit balance is too
  low", então `LlmTerminalError`.
- [ ] Dado 500, então `LlmError` que não é terminal.
- [ ] Dado `stop_reason=refusal`, então `LlmError` "refused"; dada saída estruturada cortada
  em `max_tokens`, então `LlmError` "max_tokens".

Settings e fábrica:

- [ ] Dado `LLM_PROVIDER=anthropic` sem chave, então o `Settings` falha citando
  `ANTHROPIC_API_KEY`.
- [ ] Dado `anthropic` com chave e `API_APP_URL`, então os dois modelos default são
  `claude-sonnet-5-5` e a chave não aparece no `repr`.
- [ ] Dada a fábrica com config e chave, então devolve o gateway Anthropic; sem chave,
  `ValueError` citando `anthropic`.

Harness (funções puras):

- [ ] As medidas leem fases, degradadas e o juiz da sessão; sessão sem entregável mede vazio.
- [ ] O ensaio conta as linhas que atendem e guarda resposta (cortada), destino e motivo.
- [ ] O agregado guarda o pior caso por par.
- [ ] Regressão é tudo que piorou; custo maior não é regressão.
- [ ] Sessão `done` que perdeu o entregável é regressão; sessão em erro sem entregável não
  marca ausência.
- [ ] O perfil do comitê conta as chamadas do motor pela topologia; a estimativa precifica
  os tokens; o comitê sai em torno de US$ 1 a 1,5 por sessão no preço de referência.
- [ ] O custo da sessão sai dos tokens de cada chamada ao preço informado.

`mypy --strict` cobre `scripts/`: as respostas da API no script precisam de tipo.

## 8. Deploy e operação

- **Dependência nova:** `anthropic` — versão travada no lock: **2.3.0** (traz `httpx2`,
  `jiter`, `docstring-parser`, `sniffio`, `anyio`, `pydantic`, `opentelemetry-api`,
  `typing-extensions`). Fixe `anthropic==2.3.0` no `pyproject.toml`, como as demais
  dependências do app (todas com `==`), e rode `uv lock`.
- **`.env.example`:** bloco novo depois do LiteLLM com `ANTHROPIC_API_KEY=`,
  `ANTHROPIC_ORCHESTRATOR_MODEL=claude-sonnet-5-5`,
  `ANTHROPIC_PARTICIPANT_MODEL=claude-sonnet-5-5`, `ANTHROPIC_MIN_OUTPUT_TOKENS=8000`.
- **`docker-compose.anthropic.yml`** (override local, sem segredo no arquivo), no serviço
  `api`: `LLM_PROVIDER: anthropic`, `ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY:?defina
  ANTHROPIC_API_KEY}`, os dois modelos, `ORCHESTRATOR_REASONING_EFFORT: medium`,
  `PARTICIPANT_REASONING_EFFORT: medium`, `MODEL_PRICING` do Sonnet (§3),
  `API_APP_URL: http://127.0.0.1:59999` (o ledger não roda local; o publicador é fail-open e
  o custo fica no `orch_llm_call`) e `DEFAULT_MAX_COST_USD: "3.00"`. Uso:
  `ANTHROPIC_API_KEY=... docker compose -f docker-compose.yml -f docker-compose.anthropic.yml up -d api`;
  volta ao fake com `docker compose up -d api`.
- **Rodar a avaliação:** API de pé com o provedor que se quer medir; JWT que a API aceita
  (`cliente` do tenant das sessões; `mjv-admin` para ler as fichas e ensaiar o roteiro);
  `DATABASE_URL` no ambiente para o consumo. Ordem: `estimar` antes de gastar → `rodar` →
  `linha-de-base` (a primeira vez, ou quando o conjunto muda) → nas rodadas seguintes,
  `rodar` e `comparar`.
- **Sem migration e sem mudança de ordem de deploy.** Em ambiente compartilhado, o provedor
  só muda pelo secret (`LLM_PROVIDER`, `ANTHROPIC_*`, `MODEL_PRICING`); edite o secret só de
  forma aditiva, porque outras apps leem o mesmo JSON.
- **Armadilha da base:** o `exemplo-comite` local não tem estrutura de entregável, então a
  base dele marca `entregavel_ausente: true`. Squad com estrutura precisa de base própria.

## 9. Fora do escopo

- Rodar a avaliação na CI (custa dinheiro e demora).
- Base com o modelo de produção e com os squads que têm estrutura de entregável (pede o
  ambiente de dev).
- A medida de concordância entre repetições: os dados começam a ser guardados, o cálculo não.
- Estabilizar a recomendação de topo do entregável entre sessões (produto; 39/40).
- Prompt caching explícito, streaming pela Claude API e Batch API.
- Persistir o LRU de raciocínio fora do processo.
- As mudanças de comportamento da §5.3 atribuídas a 41 e 43: são escritas nessas notas.
- As operações novas do ledger do Studio (`squad_studio_roteiro`, `squad_studio_compose` em
  `app/shared/application/llm_usage.py` e `llm_call_context.py`): pertencem às frentes do
  roteiro (41) e do compositor (44), não ao provedor.
