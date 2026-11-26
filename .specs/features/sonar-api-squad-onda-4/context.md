# Onda 4 — `api-ai-squad` no sonarlab — Decisões de contexto

**Feature:** `sonar-api-squad-onda-4`
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Retrato base:** análise **`5bd9ec20`, 2026-08-16T16:32:18 UTC** — medida com User Token em 16/08
**Data:** 2026-08-16

---

## D1 — Escopo: fecha o gate **e** os 19 LOW; os 2 TODO ficam fora

**Decisão do usuário.** A onda cobre os 3 MEDIUM (que sustentam as 2 condições em ERROR) mais os
19 LOW. `code_smells` vai de 24 para **2**.

**Por que os 2 `S1135` (TODO) ficam de fora:** "completar a tarefa do TODO" é trabalho de produto,
não de análise estática — a regra não diz o que fazer, diz que existe um lembrete. E `INFO` **não
entra em condição nenhuma** do gate: as 14 condições foram lidas uma a uma na API e nenhuma cobra
`INFO` nem `code_smells` absoluto. Zerá-los seria apagar lembrete legítimo para mover um número que
ninguém cobra.

**Alternativas descartadas:** (a) *só os 3 MEDIUM* — 7 minutos de débito, viraria o `alert_status`
para OK e pararia ali; recusada porque os 19 LOW são quase todos mecânicos e ficariam como dívida
sem dono. (b) *zerar os 24* — exigiria decidir o destino de cada TODO, que é conversa de produto.

---

## D2 — A guarda entra: `ruff` local + aviso não-bloqueante no CI

**Decisão do usuário.** O serviço ganha `ruff` com um `select` **explícito e estreito**, rodando no
gate local e como passo de **aviso** no `buildspec.yml`.

**O fato que motiva:** medido em 16/08 — o `api-ai-squad` **não tem linter Python nenhum**. Não há
`ruff`, `flake8` nem `pylint` no `pyproject.toml` (que não existe), no `requirements-dev.txt`, no
`.venv` ou no `buildspec.yml`. O único sinal de que a ideia já passou por aqui é o
`package.json`, cujo script `clean` já apaga um `.ruff_cache` que nunca é criado.

Consequência medida: as três ondas seguidas de "rastro do refactor" (`S1854`, `S1481`, `S1172`) só
foram descobertas **depois** do build de `homolog` — um ciclo de horas para achados que um linter
local resolve em 1 segundo.

**Por que `select` estreito e não o default do ruff:** medido. O default (`E4,E7,E9,F`) mais as
regras que o ruff liga sozinho devolve **293 achados** neste código — 144 `UP045`, 34 `ISC004`, 26
`BLE001`… Adotar o conjunto largo seria uma onda inteira por si, e afogaria o sinal que interessa.
O conjunto estreito (`F821,F841,RUF059,ARG001,ARG002,N806,C408,C416,C417,C419`) devolve **31**, e
esses 31 **contêm todos os 22 achados** de Sonar que esta onda fecha.

**Por que não-bloqueante no CI:** é a política já vigente no `buildspec.yml` deste serviço — o passo
de cobertura e a guarda `sonar-buildspec-check.mjs` já rodam com `|| echo "AVISO…"`. Um linter novo
bloqueando derrubaria o build por regra de estilo, e o histórico deste repositório mostra o custo
disso ([[project_frontend_buildspec_ponteiro_sem_arquivo]] — 6 dias sem deploy do front).

**Alternativas descartadas:** (a) *só local* — quem não roda local segue descobrindo pelo Sonar;
(b) *nada* — deixa o ciclo intacto, e a onda 4 existe justamente porque ele se repetiu 3 vezes.

---

## D3 — Os 2 `F821` de `src/engine/runner.py` são **benignos**, e isso é decisão, não omissão

Medido: `src/engine/runner.py:16` tem `from __future__ import annotations`. Com ele **toda anotação
vira string e nunca é avaliada** — o `Recipe` "indefinido" das linhas 150 e 374 só quebraria se
alguém chamasse `typing.get_type_hints()` sobre elas, o que ninguém faz.

**Decisão:** corrigir mesmo assim, mas pelo caminho certo — `Recipe` entra num bloco
`if TYPE_CHECKING:` importado de `corpus.entities`, **não** um `# noqa`. Motivo: com o `select` de
D2 ligado, esses 2 achados apareceriam em toda execução do linter e treinariam o time a ignorar
`F821` — exatamente a regra que pegou os 5 achados sérios desta onda.

---

## D4 — Ordem obrigatória: **teste de caracterização antes** da correção dos dois defeitos

Os dois `NameError`/`UnboundLocalError` da Fase A estão em ramos que **a suíte não alcança** — 1.228
testes passam hoje com os dois defeitos vivos. Corrigir primeiro e testar depois produziria um teste
que passa sem provar nada.

**Decisão:** para cada defeito, escrever primeiro o teste que **falha com a exceção real** no código
de hoje (vermelho observado, com o nome da exceção no output), e só então corrigir. É a mesma regra
que a onda 3 aplicou em `[[feedback_criterio_aceite_amostra_de_um]]`.

---

## D5 — O veredito é a API do sonarlab, não o painel; e a análise vem de `homolog`

Mantida da onda 3, sem alteração. User Token (`squ_`) — token de análise (`sqa_`/`sqp_`) dá 403.
`resolved=false` é obrigatório em `issues/search`. O build do `API-SQUAD` dispara de **`homolog`**,
não de `develop` ([[project_codebuild_pipelines_disparam_de_homolog]]) — medir antes do merge em
`homolog` é ler o retrato velho.

---

## D6 — `sonar.qualitygate.wait` continua fora, e esta onda não o traz de volta

Mantida. O gate **não trava deploy** deste serviço desde 31/07, e o `sonar-project.properties` traz
o `⛔ NÃO ACRESCENTE` explícito. Esta onda é dívida medida, não desbloqueio de deploy — o que dá
margem para fazer certo.
