# Triagem v2 — o processo do Dispatcher dentro do api-ai-squad

## Problem Statement

O `POST /squad/triage/suggest` (`apps/api-ai-squad/src/routes/triage.py:134`) pede à LLM um
**ranking top-N** de times e devolve a lista ordenada; o front consome `suggestions[0]` como
o time selecionado. Ou seja: **quem escolhe o time é a LLM, sozinha** — e quando nenhum time
do catálogo serve, a resposta é **502**, um erro técnico no lugar de uma decisão do usuário.

O `POST /squad/sessions/analyze` do `apps/api-ai-squad-legacy`
(`src/adapters/http/routes/analyze.py:25`) faz o processo certo, e ele é explícito no
guardrail (`src/domain/dispatch/choice.py`, réplica do Passo 2b do `dispatcher.md`): **2+
candidatos NUNCA resolvem sozinhos** — viram uma pausa para o usuário decidir, "SEMPRE
apresente como (b), mesmo que um pareça ligeiramente melhor"; e **0 candidatos** apresentam
o catálogo INTEIRO (Passo 2c), nunca um erro.

Esta spec traz esse processo para o `api-ai-squad` como uma **v2 da rota de triagem**, em
path novo, com a v1 intacta.

## Goals

- [x] `POST /squad/triage/suggest/v2` decide por `resolve_choice`, não por ranking: 1
      candidato → escolha automática; 2+ → escolha do usuário com a razão de cada um; 0 →
      catálogo inteiro para escolher.
- [x] O prompt do Dispatcher (`build_triage_prompt`) é replicado **verbatim**, incluindo o
      guardrail em prosa ("nunca escolha um vencedor sozinho quando mais de um se encaixa").
- [x] O universo de escolha é o retrato ÚNICO da interseção hub × corpus — o mesmo conjunto
      alimenta o prompt e a projeção dos nomes (fiel ao `CatalogView` do legacy).
- [x] Id alucinado pela LLM continua descartado (endurecimento da v1 que o legacy **não**
      tem) e nunca vira execução.
- [x] Nenhuma resposta ou mensagem de erro revela provider, modelo ou endpoint.
- [x] **Zero alteração de estrutura de dados**: nenhuma migration, nenhum ORM tocado, nenhum
      shape de store alterado — a v2 lê só o que o `api-ai-squad` já tem.

---

## Restrição dura — nenhuma estrutura de dados muda

**A v2 é 100% leitura, sobre o que já existe no `api-ai-squad`.** Esta restrição vence
qualquer requisito abaixo: se algum deles só puder ser satisfeito criando ou alterando
estrutura, ele é cortado, não a restrição.

Proibido nesta spec:

| Proibido | Por quê importa aqui |
| --- | --- |
| Migration Alembic (tabela, coluna, índice, constraint) | O schema `crew` é compartilhado com o motor e com o catálogo do hub. |
| Alterar qualquer ORM em `src/models.py` | Inclui não acrescentar coluna "só de leitura". |
| Alterar o **shape de retorno** de `store_catalog.*` / `store_corpus.*` | `list_squads` já serve `GET /squad/catalog/squads` e `GET /squad/squads`; mudar o dict muda essas rotas junto. |
| Reingerir, semear ou corrigir dados do corpus | Corpus vazio é um estado a **detectar e reportar** (502), não a consertar. |
| Novo campo em tabela para a triagem (ex.: "para quê", "gatilho") | O legacy tem `para_que`/`gatilho` porque lê `teams/INDEX.md`. Aqui **não existem** — a v2 usa o que há. |

Permitido: **funções novas de leitura** em `store_catalog.py`/`store_corpus.py` que
consultem as tabelas existentes e devolvam um dict novo, desde que não alterem nenhuma
função já consumida por rota.

### Os dados realmente disponíveis (verificados no código)

Hub — `store_catalog.list_squads("live")` → `_squad_dict` (`store_catalog.py:126`):
`id`, `name`, `mission`, `status`, `leadId`, `leadTitle`, `keywords`, `members`,
`category?`, `knowledgeIds?`, **`engineSlug?`** (omitido quando `NULL`).

Corpus — `store_corpus.list_squads()` (`store_corpus.py:225`):
`slug`, `name`, `recipe`, `description`.

Consequências que a spec já absorve:

- **Não existe `para_que` nem `gatilho`.** O papel de "Para quê" na linha do prompt é do
  `mission` do hub, com fallback para o `description` do corpus.
- **`ordinal` NÃO vem no payload** — `list_squads` só ordena por ele (`ORDER BY ordinal`).
  Onde a spec precisa de ordem estável, o critério é a **posição na lista**, nunca um campo.
- **`name` e `mission` são nuláveis** no `SquadORM`, e `engineSlug` pode nem existir na
  chave. Toda leitura usa `.get()` com fallback declarado.

---

## Out of Scope

| Item | Razão |
| --- | --- |
| Qualquer alteração de schema, ORM ou shape de store | Restrição dura acima. |
| SSE, roteiro de etapas, `event: stage`/`result` | D1: a narração da triagem no api-ai-squad é do front (`triage_script_lines`). O que está errado é a decisão, não o transporte. |
| Cunhar `session_id` / criar sessão na triagem | D1: no api-ai-squad a sessão nasce no `POST /squad/sessions`. Mover isso para a triagem é reescrever o ciclo de vida da sessão. |
| Migrar o front para a v2 | D4: consumir `{selected}` vs `{prompt, options[]}` reescreve `triage-agent.ts` e cria uma tela que hoje não existe (escolher no catálogo inteiro). Spec própria. |
| Alterar ou remover a v1 `/triage/suggest` | D3: fica intacta até o front migrar. |
| Retomada/`resume` da escolha (o `interrupt()` do legacy) | Aqui a "pausa" é a própria resposta HTTP: o usuário escolhe e o front chama `POST /squad/sessions`. Não há grafo para retomar. |
| Portar `domain/`, `ports/` ou a hexagonal do legacy | O api-ai-squad é o protótipo flat "Crew Engine". Replica-se o PROCESSO, não a arquitetura. |

---

## User Stories

### P1: Decidir como o Dispatcher decide ⭐ MVP

**User Story**: Como usuário da triagem, quero que o sistema só escolha o time por mim
quando houver um único candidato claro — e que me deixe decidir quando mais de um serve —
para não executar um squad que eu nunca escolhi.

**Why P1**: é o defeito que motivou a spec. Sem isso, o resto é cosmético.

**Acceptance Criteria**:

1. WHEN a triagem devolve **exatamente 1** candidato válido THEN o sistema SHALL responder
   `200` com `{"selected": {squadId, engineSlug, name}}` e nenhum campo `options`.
2. WHEN a triagem devolve **2 ou mais** candidatos válidos THEN o sistema SHALL responder
   `200` com `{"prompt", "options": [...]}` contendo **todos** os candidatos válidos, cada
   um com o `reason` que a LLM deu, e SHALL **não** emitir `selected` — mesmo que um pareça
   melhor que os outros.
3. WHEN a triagem devolve **0** candidatos válidos (lista vazia, ou só ids fora do catálogo)
   THEN o sistema SHALL responder `200` com `{"prompt", "options": [...]}` contendo o
   catálogo INTEIRO, usando a missão de cada time como `reason`.
4. WHEN o caso é ambíguo (2+) THEN o `prompt` SHALL ser
   `"O desafio proposto combina com mais de um time. Escolha um time para trabalhar nele."`
5. WHEN nenhum time casou (0) THEN o `prompt` SHALL ser
   `"Nenhum time parece combinar com o desafio automaticamente. Escolha um time da lista ou solicite a criação"`
6. WHEN a resposta é montada THEN `squadId`, `engineSlug` e `name` SHALL vir do BANCO
   (retrato do catálogo), nunca do texto do modelo — só `reason` é texto da LLM.

**Independent Test**: com provider dublê devolvendo 1, 2, 0 e "só ids inexistentes",
`TestClient` sem lifespan verifica os quatro shapes de resposta. Não precisa de banco nem de
rede.

---

### P1: Prompt do Dispatcher, verbatim ⭐ MVP

**User Story**: Como operador, quero que a LLM receba exatamente as instruções do Dispatcher
legado, para que a v2 decida como o `/sessions/analyze` decide e não como um ranqueador.

**Why P1**: o guardrail em código não adianta se o prompt continua pedindo "ordene do mais
para o menos aderente" — o modelo devolveria sempre a lista cheia e todo desafio viraria
caso ambíguo.

**Acceptance Criteria**:

1. WHEN o prompt é montado THEN o texto SHALL ser o de
   `domain/dispatch/triage.py::build_triage_prompt`, verbatim:
   `"Você é o Dispatcher: compare o pedido do usuário contra o catálogo de times e aponte QUAIS times poderiam atender esse pedido. Pode ser mais de um — nunca escolha um vencedor sozinho quando mais de um se encaixa, o usuário decide em caso de ambiguidade. Se nenhum time do catálogo servir, devolva uma lista vazia.\n\nCatálogo de times:\n{catalog_text}\n\nPedido do usuário:\n{intake}"`
2. WHEN o catálogo é serializado no prompt THEN cada linha SHALL ter a forma
   `- {engineSlug}: {missão} (receita: {recipe})`.
3. WHEN a chamada é feita THEN o schema forçado SHALL ser `{"candidates": [{"team",
   "reason"}]}` — nada de `limit`, nada de ordem como sinal.
4. WHEN a rota é chamada THEN ela SHALL **não** aceitar `limit`: truncar candidatos é
   reintroduzir a eleição de um vencedor pelo servidor.
5. WHEN o texto do prompt for alterado THEN um teste de paridade SHALL falhar comparando com
   a string do legacy.

**Independent Test**: provider dublê guarda o prompt recebido; o teste compara com a
constante copiada do legacy e confere as linhas do catálogo.

---

### P1: Retrato único do catálogo (hub × corpus) ⭐ MVP

**User Story**: Como usuário, quero que os times sugeridos sejam os que a plataforma
consegue mostrar E o motor consegue rodar, para que "Executar" nunca falhe por um time que a
triagem inventou existir.

**Why P1**: sem o cruzamento, a v2 herda o furo da v1 — o universo é o catálogo de exibição
e o `engineSlug` pode não ter manifesto no corpus.

**Acceptance Criteria**:

1. WHEN a rota é chamada THEN ela SHALL ler `store_catalog.list_squads("live")` e
   `store_corpus.list_squads()` **uma vez por request** e usar o MESMO retrato para montar o
   prompt e para projetar a resposta.
2. WHEN um squad do hub não tem `engineSlug` THEN ele SHALL ficar fora do universo (regra já
   existente na v1).
3. WHEN um squad do hub tem `engineSlug` sem manifesto correspondente em
   `crew_squad_manifests` THEN ele SHALL ficar fora do universo E SHALL gerar um
   `log.warning` identificando o squad e o slug órfão.
4. WHEN a `recipe` de uma linha do prompt é escrita THEN ela SHALL vir do manifesto do
   corpus.
5. WHEN a missão de uma linha do prompt é escrita THEN ela SHALL vir do `mission` do hub, com
   fallback para o `description` do corpus e, na ausência dos dois, string vazia.
6. WHEN a interseção é vazia THEN o sistema SHALL responder `502` com
   `"catálogo sem time executável"` **antes** de chamar a LLM.
7. WHEN o retrato é montado THEN ele SHALL usar EXCLUSIVAMENTE os campos que
   `store_catalog.list_squads` e `store_corpus.list_squads` já devolvem hoje, lidos com
   `.get()` (`engineSlug` pode não existir na chave; `name`/`mission` podem ser `None`), e
   SHALL **não** exigir migration, coluna nova nem mudança no shape dessas funções.

**Independent Test**: dublês das duas listas; o teste confere que um squad sem `engineSlug`,
um com `engineSlug` órfão e um manifesto sem squad no hub não aparecem no prompt nem nas
`options`.

---

### P1: Nada de default, nada de vazamento ⭐ MVP

**User Story**: Como operador, quero que a falha da triagem seja declarada e opaca, para que
nem um time assumido nem o nome do modelo cheguem ao cliente.

**Why P1**: `/squad/*` é publicado pelo ALB sem auth. A rota é superfície de ataque, e a
mensagem de erro é a porta dos fundos.

**Acceptance Criteria**:

1. WHEN a chamada à LLM falha (provider fora, timeout, JSON irrecuperável) THEN o sistema
   SHALL responder `502` com `"não foi possível sugerir times agora"` e SHALL registrar a
   exceção completa apenas no log do servidor.
2. WHEN o banco está fora THEN o sistema SHALL responder `503` via `routes/_guard.guard`.
3. WHEN o `challenge` é vazio ou só espaços THEN o sistema SHALL responder `422`.
4. WHEN a resposta é serializada THEN ela SHALL **não** conter provider, modelo, deployment,
   endpoint ou qualquer campo derivado deles — em nenhum dos três shapes.
5. WHEN a LLM devolve ids inexistentes THEN o sistema SHALL descartá-los com `log.warning` e
   SHALL cair no caso "0 candidatos" (catálogo inteiro), **não** em 502.
6. WHEN a LLM repete o mesmo id THEN o sistema SHALL deduplicar preservando a primeira
   ocorrência.

**Independent Test**: estender `tests/test_nao_vaza_llm.py` para varrer a v2 nos três shapes
e nos dois caminhos de erro (502 de LLM e 502 de catálogo vazio).

---

### P2: Distinguir "id alucinado" de "nenhum time serve" no log

**User Story**: Como operador, quero saber se o caso "0 candidatos" veio de uma lista
legitimamente vazia ou de ids inventados, para não caçar um problema de catálogo que é do
modelo.

**Why P2**: os dois casos produzem a MESMA resposta HTTP (catálogo inteiro). Sem o log, são
indistinguíveis em produção — e são problemas opostos.

**Acceptance Criteria**:

1. WHEN a LLM devolve lista vazia THEN o log SHALL dizer que nenhum time casou.
2. WHEN a LLM devolve N ids e todos são descartados THEN o log SHALL dizer quantos foram
   descartados e quais.

**Independent Test**: `caplog` nos dois cenários.

---

### P3: Comparar v1 e v2 no mesmo desafio

**User Story**: Como operador em dev, quero rodar o mesmo desafio nas duas rotas e ver as
duas decisões lado a lado, para justificar a migração do front.

**Why P3**: acelera a UAT, mas não bloqueia a entrega.

**Acceptance Criteria**:

1. WHEN um script de dev recebe um desafio THEN ele SHALL chamar as duas rotas e imprimir a
   decisão de cada uma.

---

## Edge Cases

- WHEN dois squads do hub apontam para o MESMO `engineSlug` THEN o prompt teria duas linhas
  com o mesmo id e a LLM não conseguiria distingui-las. O sistema SHALL manter o **primeiro
  na ordem devolvida por `list_squads`** (que já vem `ORDER BY ordinal`; o campo `ordinal`
  **não** está no payload), descartar o outro e registrar `log.warning` com os dois
  `squadId`.
- WHEN `crew_squad_manifests` está vazia (corpus não ingerido no ambiente) THEN a interseção
  é vazia → `502` "catálogo sem time executável" + o warning que `store_corpus.list_squads`
  já emite.
- WHEN o `challenge` é muito longo THEN o sistema SHALL enviá-lo como está (a v1 também não
  trunca) — cortar mudaria a decisão em silêncio.
- WHEN a LLM devolve `reason` vazio no caso ambíguo THEN o sistema SHALL emitir `reason: ""`
  (não inventa justificativa e não descarta o candidato — o time É válido).
- WHEN o guardrail cai no caso 0 THEN o catálogo inteiro SHALL ser projetado na **ordem em
  que `store_catalog.list_squads` devolveu** (ordem estável do hub, não a do modelo).
- WHEN `name` ou `mission` do hub são `NULL` THEN o sistema SHALL cair no `name` /
  `description` do manifesto do corpus e, na ausência dos dois, em string vazia — sem nunca
  derivar rótulo do slug.

---

## Contrato da rota (referência para o design)

```
POST /squad/triage/suggest/v2
{ "challenge": "..." }                        # sem `limit` (P1/AC-4)
```

**200 — 1 candidato (escolha automática)**
```json
{ "selected": { "squadId": "squad-innovation-v3",
                "engineSlug": "innovation-crew-v3",
                "name": "Sprint de conceito" } }
```

**200 — 2+ candidatos (o usuário decide) / 0 candidatos (catálogo inteiro)**
```json
{ "prompt": "O desafio proposto combina com mais de um time. Escolha um time para trabalhar nele.",
  "options": [ { "squadId": "...", "engineSlug": "...", "name": "...", "reason": "..." } ] }
```

`422` desafio vazio · `502` catálogo sem time executável ou LLM indisponível ·
`503` catálogo indisponível (banco fora).

> Ver o **ponto em aberto** em `context.md`: a spec emite `squadId`+`engineSlug` e **não** o
> campo `team` do legacy (lá, `team` É o slug do motor; aqui há dois ids reais e distintos).

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| TRIAGE2-01 | P1: Guardrail — 1 candidato → `selected` | Execute | Done |
| TRIAGE2-02 | P1: Guardrail — 2+ → `options` com todos os candidatos, sem `selected` | Execute | Done |
| TRIAGE2-03 | P1: Guardrail — 0 → `options` com o catálogo inteiro | Execute | Done |
| TRIAGE2-04 | P1: Prompts de pausa verbatim (ambíguo / sem match) | Execute | Done |
| TRIAGE2-05 | P1: Dados projetados vêm do banco; só `reason` é da LLM | Execute | Done |
| TRIAGE2-06 | P1: `build_triage_prompt` verbatim + linha `- slug: missão (receita: X)` | Execute | Done |
| TRIAGE2-07 | P1: Schema `{candidates:[{team,reason}]}`; rota sem `limit` | Execute | Done |
| TRIAGE2-08 | P1: Retrato único hub × corpus, uma leitura por request | Execute | Done |
| TRIAGE2-09 | P1: `engineSlug` ausente ou órfão → fora do universo (+warning) | Execute | Done |
| TRIAGE2-10 | P1: Interseção vazia → 502 antes de gastar LLM | Execute | Done |
| TRIAGE2-11 | P1: 502/503/422 declarados; exceção completa só no log | Execute | Done |
| TRIAGE2-12 | P1: Zero vazamento de provider/modelo nos 3 shapes e nos erros | Execute | Done |
| TRIAGE2-13 | P1: Id alucinado descartado → cai no caso 0, não em 502 | Execute | Done |
| TRIAGE2-14 | P1: Deduplicação preservando a primeira ocorrência | Execute | Done |
| TRIAGE2-15 | P1: v1 `/triage/suggest` inalterada (teste de regressão) | Execute | Done |
| TRIAGE2-16 | P2: Log distingue lista vazia de ids descartados | Execute | Done |
| TRIAGE2-17 | P3: Script de comparação v1 × v2 | Execute | Done |
| TRIAGE2-18 | Restrição: zero migration / ORM / shape de store alterado | Execute | Done |
| TRIAGE2-19 | Restrição: só campos já disponíveis; `.get()` + fallbacks para nulos | Execute | Done |
| TRIAGE2-20 | Restrição: ordem estável vem da posição na lista, não de `ordinal` | Execute | Done |

**Coverage:** 20 requisitos · mapeamento para tasks pendente (fase Tasks).

---

## Success Criteria

- [ ] O mesmo desafio que hoje devolve 3 times ranqueados devolve, na v2, `selected` quando
      há um candidato claro e `options` quando há ambiguidade — verificado em dev com LLM
      real contra o RDS dev. **Pendente**: implementação coberta só por testes com
      provider/catálogo dublados; a UAT com LLM real fica para quando o front consumir a v2
      (D4) ou for rodada manualmente com `scripts/dev/compara_triagem.py` (T7).
- [x] Um desafio fora do domínio de todos os times devolve `200` com o catálogo inteiro, não
      `502` — `test_zero_candidatos_devolve_catalogo_inteiro` /
      `test_zero_candidatos_vira_catalogo_inteiro_na_ordem_da_lista`.
- [x] Um id inventado pelo modelo nunca chega à resposta —
      `test_validar_descarta_id_fora_do_catalogo` /
      `test_somente_ids_alucinados_cai_no_catalogo_inteiro_nao_em_erro`.
- [x] `tests/test_nao_vaza_llm.py` cobre a v2 (5 testes novos) e continua verde.
- [x] A suíte do `api-ai-squad` fecha com as **mesmas 22 falhas pré-existentes** em cada uma
      das 7 tasks (comparado por diff de IDs contra `/tmp/baseline_triage_v2.txt`, não por
      contagem) — 504 passed, 22 failed (mesmos IDs), 139 skipped ao final.
- [x] `/squad/triage/suggest` (v1) responde byte-a-byte como antes —
      `tests/test_triage_v2_regressao.py`.
- [x] `git diff` da entrega **não** toca `src/models.py`, `alembic/`, nem altera assinatura
      ou shape de retorno de função existente em `store_catalog.py` / `store_corpus.py` —
      `git diff --stat 68edfd6c..HEAD -- src/models.py alembic src/store_catalog.py
      src/store_corpus.py` vazio, conferido a cada task.
- [x] `GET /squad/catalog/squads` e `GET /squad/squads` respondem idênticos ao antes da
      entrega — `tests/test_triage_v2_regressao.py`.
