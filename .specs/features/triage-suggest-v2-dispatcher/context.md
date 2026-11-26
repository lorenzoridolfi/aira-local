# Contexto — decisões do usuário (triage/suggest v2)

Registro das áreas cinzentas resolvidas antes da spec. Cada decisão fecha uma bifurcação
que mudaria materialmente o trabalho.

---

## D1 — Transporte: JSON síncrono com a semântica do guardrail

**Escolhido:** continua `POST` JSON síncrono (sem SSE, sem cunhar `session_id`, sem criar
sessão), mas o MIOLO é o do `/sessions/analyze`: prompt do Dispatcher → structured
`TriageMatches` → guardrail `resolve_choice`. A resposta passa a ser
`{selected}` **ou** `{prompt, options[]}`, como o `project_outcome` do legacy.

**Descartado:** réplica literal com SSE + roteiro + `session_tracker`.

**Por quê:** o que está ERRADO hoje é a DECISÃO (a LLM elege o vencedor sozinha e "nenhum
time serve" vira 502), não o transporte. O roteiro SSE do legacy é narração cosmética
(DR-HTTP-1 daquele projeto) e no api-ai-squad quem narra a triagem é o front, com o
`triage_script_lines` do catálogo. Trazer o SSE junto arrastaria criação de sessão,
`stream_ticket` e status durável — outro escopo, e nenhum deles participa da decisão.

---

## D2 — Universo de escolha: hub × corpus cruzados

**Escolhido:** parte de `store_catalog.list_squads("live")` filtrado por `engineSlug`
(nome, missão e keywords que o front exibe) e cruza com `store_corpus.list_squads()`
(`crew_squad_manifests` — o que o motor de fato executa). Time do hub cujo `engineSlug`
não tem manifesto no corpus fica FORA do universo, com warning.

**Descartado:** só o corpus (perde `squadId`/missão/keywords e o front não teria como
ligar a sugestão ao card) · só o hub (é o de hoje: nada garante que o `engineSlug`
exista no motor — sugerir um time sem manifesto produz um Executar que falha depois).

**Por quê:** é a tradução fiel do `CatalogView` do legacy, onde o catálogo do prompt e os
nomes de exibição saem do MESMO retrato. Aqui a "superfície de roteamento" está partida em
duas tabelas, então o retrato único é a interseção — e a interseção é justamente o
conjunto dos times que a UI consegue mostrar E o motor consegue rodar.

---

## D3 — Convivência: v2 em rota nova, v1 intacta

**Escolhido:** `POST /squad/triage/suggest/v2`. `/squad/triage/suggest` continua
respondendo exatamente como hoje.

**Por quê:** o front está em produção na v1 (`triage-suggest.ts` lê `suggestions[]` e usa
`suggestions[0]` como selecionado). Contrato novo + rota nova permite rodar o mesmo desafio
nas duas em dev e comparar a decisão antes de migrar.

---

## D4 — Escopo: só backend

**Escolhido:** a spec fecha em `apps/api-ai-squad` (rota, catálogo, prompt, guardrail,
testes). O front continua na v1.

**Por quê:** consumir `{selected}` vs `{prompt, options[]}` muda a máquina de estados da
triagem (`triage-agent.ts`) — inclusive o caso novo "nenhum time casou, escolha no catálogo
inteiro", que hoje não existe na UI. É spec própria, com UAT própria.

---

## D5 — Só os dados que já existem; nenhuma estrutura muda

**Escolhido (instrução explícita do usuário):** a v2 usa exclusivamente os dados já
disponíveis no `api-ai-squad`. **Nenhuma estrutura de dados é alterada** — sem migration,
sem coluna, sem mexer nos ORMs, sem mudar o shape de retorno das funções de store.

**Por quê:** as mesmas funções de leitura servem `GET /squad/catalog/squads` e
`GET /squad/squads`; alterar o dict que elas devolvem mudaria essas rotas de carona. E o
schema `crew` é compartilhado com o motor — migration por causa de triagem é risco
desproporcional ao ganho.

**Impacto real na spec (não é formalidade):**

- O legacy lê `para_que` e `gatilho` do `teams/INDEX.md`. **Esses campos não existem aqui.**
  O papel de "Para quê" na linha do prompt cabe ao `mission` do hub, com fallback para o
  `description` do corpus. Paridade de PROCESSO, não de colunas.
- `_squad_dict` (`store_catalog.py:126`) **não devolve `ordinal`** — `list_squads` só ordena
  por ele. Duas regras da spec estavam apoiadas nesse campo e foram reescritas para
  "primeiro na ordem devolvida pela lista".
- `name`/`mission` são nuláveis e `engineSlug` pode nem existir na chave: toda leitura é
  `.get()` com fallback declarado.

Continua permitido acrescentar **função nova de leitura** sobre as tabelas existentes, desde
que nenhuma função já consumida por rota mude.

---

## Ponto em aberto (decidir na revisão da spec)

**Nome do campo do slug do motor na resposta.** O legacy projeta `{"team": <slug>, "name":
…}` — lá `team` É o slug do motor, porque só existe um identificador. No api-ai-squad
existem DOIS identificadores reais e distintos: `squadId` (hub, o que o card usa) e
`engineSlug` (o que o `POST /squad/sessions` executa). A spec adota
`{squadId, engineSlug, name}` e NÃO emite `team`, para não colapsar dois ids em um nome
ambíguo. Se a preferência for paridade byte-a-byte com o legacy, dá para emitir `team` como
sinônimo de `engineSlug` — só avisar antes das tasks.
