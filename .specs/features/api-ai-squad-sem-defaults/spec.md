# api-ai-squad sem defaults — a API considera somente o que foi selecionado

> **Escopo:** `apps/api-ai-squad` **exclusivamente**. Nenhum outro app do monorepo é tocado.
> **Base:** código do serviço (auditado 2026-07-25) + [`DOCUMENTACAO-TECNICA-POST-SESSIONS.md`](../squad-sessions-stream-endpoint/DOCUMENTACAO-TECNICA-POST-SESSIONS.md) (achados G6, G7, G9).
> **Status:** aguardando aprovação — nada implementado.

---

## 1. Princípio

**Nenhum valor que governe o comportamento do serviço pode ter default no código.** Toda
configuração vem de uma fonte explícita (env / secret / corpo da requisição). Fonte ausente =
**o serviço não sobe** (config de boot) ou **a requisição é recusada com 422** (contrato).
Nenhuma substituição silenciosa: um valor inválido é erro, nunca troca por outro.

## 2. Decisões tomadas

| ID | Decisão |
|---|---|
| **D-1** | **Provider/modelo vêm da env do operador, fail-loud.** `CREW_LLM_PROVIDER` e `CREW_SYNTH_PROVIDER` ausentes ⇒ o serviço não sobe. O campo `models` do POST permanece **opcional**, como override por sessão. |
| **D-2** | **Alcance total.** A regra vale para *todas* as envs do serviço, inclusive parâmetros de geração (temperature, max_tokens, timeout) e operacionais (porta, workers, caps, pool). Nenhuma exceção. |
| **D-3** | **`CREW_SSE_TICKET_SECRET` entra.** O segredo hardcoded de assinatura de ticket vira obrigatório. |
| **D-4** | **`hitl` permanece opcional** (`= False`). Exceção consciente ao princípio, para não quebrar a criação de sessões autônomas pela UI (RK-2). Registrada como dívida, não como esquecimento. |
| **D-5** | **Azure OpenAI nas fases E na síntese.** `CREW_LLM_PROVIDER=azure` e `CREW_SYNTH_PROVIDER=azure`. Ollama deixa de ser um provider em uso. |

### 2.1 Configuração alvo (D-5)

Com Azure nos dois papéis, o conjunto exigido por R2.5 se reduz a **um** bloco de credenciais —
nenhuma env de Ollama, Groq, OpenAI ou Anthropic é exigida:

```
CREW_LLM_PROVIDER=azure
CREW_SYNTH_PROVIDER=azure
AZURE_OPENAI_API_KEY=…
AZURE_OPENAI_ENDPOINT=…
AZURE_OPENAI_API_VERSION=…
CREW_AZURE_OPENAI_MODEL=gpt-5.4        # deployment das fases
CREW_SYNTH_MODEL=gpt-5.4               # deployment da síntese
```

Isto **fecha o F1** do documento companheiro (entregável vazio porque `CREW_SYNTH_PROVIDER` caía em
`ollama@localhost`, inexistente no Fargate) como consequência direta da spec, não como conserto à
parte.

**Dois efeitos colaterais de D-5 que precisam de valor decidido em T1:**

- **Os caps da síntese ficam apertados sem motivo.** `CREW_SYNTH_PRIOR_SECTION_MAX_CHARS=5000` e
  `CREW_SYNTH_PRIOR_MAX_CHARS=24000` foram dimensionados para a janela de 8192 tokens do `qwen3:14b`
  local (o comentário em `config.py:172-176` diz isso). Contra o Azure eles truncam o `prior` sem
  necessidade. Como viram env obrigatória de qualquer forma, o valor certo entra no secret em T1.
- **`CREW_SYNTH_TEMPERATURE` nasce inerte.** `gpt-5.4` é reasoning model
  (`is_reasoning_model` casa `gpt-5*`), e `_create_kwargs` **não envia** `temperature` para
  reasoning model — enviar dá 400. A env passa a existir por força da regra e é ignorada neste
  deployment. Documentar em vez de fingir que tem efeito.

## 3. Correção de premissa

`ideation-workshop-v3` **não é um default da API.** `Squad.recipe` é campo obrigatório
(`src/engine/models.py:85`, sem default) e o valor vem do manifesto:
`data/squads/innovation-crew-v3.yaml` declara `recipe: ideation-workshop-v3`. O único default
estático é o **squad** (`src/routes/sessions.py:59`); a receita é consequência dele. **R1 resolve
os dois.**

---

## 4. Requisitos

### R1 — Contrato do POST sem defaults

| Campo | Hoje | Passa a ser |
|---|---|---|
| `squad` | `= "innovation-crew-v3"` (`routes/sessions.py:59`) | **obrigatório** — ausente ⇒ `422` |
| `hitl` | `= False` (`:66`) | **inalterado** — exceção D-4, ver dívida DV-1 |
| `challenge` | obrigatório | inalterado |
| `models` | opcional | **opcional** (D-1) — quando presente, vence a env |
| `client_key` | opcional | inalterado (idempotência, não é seleção) |

**R1.1** A mensagem de erro nomeia o campo faltante. Ausência de campo obrigatório continua a ser
recusada **antes** do semáforo de concorrência, preservando a propriedade da §4.1 do documento
(caminho de erro não consome vaga).

### R2 — Boot fail-loud para toda env

**R2.1** Introduzir helpers de leitura obrigatória em `src/config.py`:

```python
def _required(name: str) -> str: ...          # ausente ou vazio → ConfigError
def _required_int(name: str) -> int: ...
def _required_float(name: str) -> float: ...
def _required_bool(name: str) -> bool: ...
```

**R2.2** O erro é **agregado**: o boot coleta *todas* as envs faltantes e falha uma vez, listando
o conjunto. Falhar numa por vez transformaria o deploy em 28 tentativas.

**R2.3** `ConfigError` nunca ecoa valores — só nomes de chave. (Vale a lição já registrada no
projeto: mensagem de erro de config que ecoa o merge das sources vaza segredo.)

**R2.4 — Envs sempre obrigatórias** (lidas em todo boot, independente do provider):

```
API_HOST · API_PORT
CREW_SSE_TICKET_SECRET · CREW_SSE_TICKET_TTL · REDIS_URL
CREW_LLM_PROVIDER · CREW_LLM_TEMPERATURE · CREW_LLM_MAX_TOKENS
CREW_LLM_MAX_RETRIES · CREW_LLM_TIMEOUT
CREW_MAX_WORKERS · CREW_MAX_CONCURRENT_SESSIONS
CREW_ORCH_SECTION_MAX_CHARS · CREW_ORCH_CONTEXT_MAX_CHARS
CREW_SYNTH_PROVIDER · CREW_SYNTH_MODEL · CREW_SYNTH_MAX_TOKENS
CREW_SYNTH_TEMPERATURE (nova — hoje é `0.2` hardcoded em provider.py:757)
CREW_SYNTH_TIMEOUT · CREW_SYNTH_PRIOR_SECTION_MAX_CHARS · CREW_SYNTH_PRIOR_MAX_CHARS
CREW_SKILL_DIR · CREW_DOSSIER_FILE_MAX_CHARS · CREW_DOSSIER_MAX_CHARS
AWS_SECRET_ARN · AWS_REGION
DB_SCHEMA · POOL_SIZE · MAX_OVERFLOW · POOL_RECYCLE · ECHO_SQL
```

**R2.5 — Envs obrigatórias conforme o provider selecionado.** Exigir a chave da Anthropic quando o
operador escolheu Azure tornaria o serviço imbootável sem motivo. A obrigatoriedade é resolvida
*depois* de conhecer `CREW_LLM_PROVIDER` e `CREW_SYNTH_PROVIDER`, para a união dos dois:

| Provider selecionado | Exige |
|---|---|
| `ollama` | `CREW_OLLAMA_BASE_URL` · `CREW_OLLAMA_MODEL` · `CREW_OLLAMA_REASONING_EFFORT` |
| `azure` | `AZURE_OPENAI_API_KEY` · `AZURE_OPENAI_ENDPOINT` · `AZURE_OPENAI_API_VERSION` · `CREW_AZURE_OPENAI_MODEL` |
| `groq` | `CREW_GROQ_API_KEY` · `CREW_GROQ_BASE_URL` · `CREW_GROQ_MODEL` |
| `openai` | `OPENAI_API_KEY` · `CREW_OPENAI_MODEL` |
| `anthropic` | `ANTHROPIC_API_KEY` · `CREW_ANTHROPIC_MODEL` · `ANTHROPIC_BASE_URL` |
| `stub` | nenhuma |

`CREW_SYNTH_BASE_URL` deixa de herdar `CREW_OLLAMA_BASE_URL` (`config.py:168`) e vira exigida
quando `CREW_SYNTH_PROVIDER=ollama`.

> **Com D-5, hoje só a linha `azure` é exigida.** A tabela permanece completa porque a resolução é
> dinâmica: trocar `CREW_SYNTH_PROVIDER` para `anthropic` amanhã passa a exigir o bloco da
> Anthropic **no boot**, sem alteração de código. É esse comportamento que se está codificando, não
> o recorte de hoje.

### R9 — Nenhum toque em Ollama quando Ollama não está configurado

`available_models()` (`provider.py:673-689`) chama `GET /api/tags` do Ollama em **todo**
`GET /squad/models`, com `except` que só loga. Com D-5 isso é uma requisição HTTP garantidamente
falha a `localhost:11434` a cada chamada do catálogo. Passa a consultar o Ollama apenas quando
`ollama` estiver entre os providers configurados.

Os campos `default_phase` / `default_synth` da resposta (`provider.py:713-714`) são **renomeados**
para `configured_phase` / `configured_synth`: não há mais "default", há o que o operador declarou.

**R2.6** `CREW_LLM_PROVIDER` / `CREW_SYNTH_PROVIDER` com valor fora do conjunto conhecido
(`ollama|azure|groq|openai|anthropic|stub`) ⇒ `ConfigError`. Hoje um valor errado cai em Ollama
sem aviso (`provider.py:582-598`, último bloco sem `if`).

### R3 — Nenhuma cadeia de fallback para Ollama

| Site | Hoje | Passa a ser |
|---|---|---|
| `provider.py:582-598` | `_make_provider` termina em Ollama sem `if` | `raise ConfigError(provider desconhecido)` |
| `provider.py:601-609` | `_default_model` → `.get(provider, OLLAMA_MODEL)` | erro para provider desconhecido |
| `provider.py:646-647` | `build_provider("")` → `get_llm_provider()` | spec vazio ⇒ `ValueError` |
| `provider.py:654` | `model.strip() or _default_model(provider)` | spec sem modelo ⇒ `ValueError` |
| `config.py:208-216` | `active_model()` → `.get(LLM_PROVIDER, LLM_PROVIDER)` | erro para provider desconhecido |
| `runner.py:170-177` | 4 ramos até `get_synth_provider()` | resolução única e explícita |

### R4 — Substituição silenciosa vira erro 🔴

Estes são o coração do pedido: o usuário **escolheu** e a API **trocou**, respondendo `200`.
É o G7 do documento.

**R4.1 — Validar `models` na admissão.** Todo spec de `models` é resolvido com `build_provider`
**no handler do POST, antes do `try_acquire()`** — mantendo a propriedade de que erro não consome
vaga. Spec inválido ⇒ `422` nomeando a chave e o spec.

**R4.2 — Fim do fail-soft de modelo no worker.** `runner.py:583-586` e `sessions.py:104-105`
deixam de logar "usando default" e passam a propagar. Com R4.1 o caso vira inalcançável pelo POST;
a guarda permanece para o caminho de retomada (`approve`).

**R4.3 — Registrar o modelo efetivo.** A sessão grava `models_effective` (o par
`{geral, synth}` de fato usado, resolvido de env+override). Sem isso não há como provar *qual*
modelo produziu um entregável.

### R5 — Remover o `FallbackProvider`

`config.py:120` (`CREW_LLM_FALLBACK`) e `provider.py:429-466`. O mecanismo troca de provider por
conta própria quando o escolhido falha, e nada na sessão registra qual respondeu — é a violação
mais direta do princípio. Removido: falha do provider escolhido continua tratada pelo fail-soft
**de conteúdo** já existente (`_(contribuição indisponível: …)` + `phase_ok=False` + `degraded`),
que reporta a falha em vez de mascará-la.

### R6 — Injeção do secret fail-loud 🔴

```python
# config.py:75-79 — hoje
except Exception as exc:
    logging.getLogger(__name__).warning(
        "Secret não injetado no env (LLM/infra caem no default): %s", exc)
    return
```

**Esta é a causa-raiz de infra.** Todo o resto da spec é anulado por ela: com o secret certo e o
IAM errado, o fetch falha, o `except` engole e *todas* as constantes caem no default — Ollama
inclusive. Passa a levantar. Sob `pytest` o injetor continua no-op (a suíte é hermética por design).

**R6.1** `AWS_SECRET_ARN`/`AWS_SECRET_NAME` ausente também passa a ser erro (hoje `return` mudo,
`config.py:68-70`).

### R7 — Suíte hermética sob envs obrigatórias

Os 22 arquivos de `tests/` importam `config`, e o `conftest.py` **zera** `AWS_SECRET_ARN` para
manter a suíte hermética. Com R2 em vigor, `import config` passa a falhar em toda a suíte.
Fixture `autouse` de sessão que popula o conjunto obrigatório com valores de teste explícitos
(provider `stub`), antes de qualquer import de `config`.

### R8 — `entrypoint.sh` sem default de porta

```sh
--port "${API_PORT:-5802}"   # hoje
```

Sob R2 a porta vem da env, e o `:-5802` deixa de existir. **Ver §6 — este item é o de maior risco
de deploy da spec.**

---

## 5. Fora de escopo

| Item | Por quê |
|---|---|
| `apps/web` e qualquer outro app | Escopo explícito do pedido |
| `Squad.language="pt-BR"`, `orchestrator_title="Facilitador"` (`engine/models.py:87-88`) | Preenchimento de manifesto incompleto, não seleção do usuário |
| `_GENERIC_TASK` / `_DEFAULT_TASK` (`runner.py:93-101`) | Conteúdo de receita, não configuração |
| Fail-soft **de conteúdo** (`_(contribuição indisponível: …)`, `phase_ok=False`) | É reporte de falha, não substituição silenciosa — e alimenta `degraded` |
| Retries do SDK (`LLM_MAX_RETRIES`) | Repetição do mesmo modelo, não troca |
| G1/G2/G4 do documento (ownership, race de idempotência, rota do ALB) | Outra spec |

---

## 6. Riscos — leia antes de aprovar

### 🔴 RK-1 · O deploy quebra sem preparação de infra

Três bloqueios simultâneos, todos fora deste repositório:

1. **`API_PORT`.** A task definition do ECS **não define `API_PORT`** — quem entrega a 5802 hoje é
   exatamente o default que R8 remove. Sem alterar a task definition **antes**, o container sobe
   sem porta e o health check nunca passa. O histórico do projeto registra esse deploy travado em
   `IN_PROGRESS` na rev 5, pela mesma causa.
2. **As ~28 envs de R2.4** precisam existir no secret `dev/aira/app` **antes** do deploy.
3. **R6 + gap de IAM.** A `AiraTaskRole` tem pendência conhecida de
   `secretsmanager:GetSecretValue`. Hoje isso degrada em silêncio; com R6 passa a **derrubar o
   boot**. É o comportamento correto — e precisa do IAM resolvido antes, ou o serviço não sobe.

**Mitigação:** T1 entrega o inventário aplicado ao secret e a alteração da task definition, e é
**gate de bloqueio** para T9 (deploy). Nenhuma implementação chega ao ECS antes disso.

### ✅ RK-2 · Resolvido por D-4

`hitl` permanece opcional, então nenhum cliente existente quebra: o front sempre envia `squad`, que
é o único campo que passa a ser obrigatório. Vira a dívida **DV-1** (§6.1).

### 🟠 RK-4 · Responses API × `AZURE_OPENAI_API_VERSION` — **a verificar em UAT**

Consequência de D-5 que **não consegui verificar sem chamar o Azure**. Em `structured()`
(`provider.py:322-333`), modelos `gpt-5+` são roteados para `client.responses.parse` quando o
cliente expõe `.responses` — e o cliente `AzureOpenAI` expõe. O `gpt-5.4` casa a regra. Se a
`api_version` configurada não servir a Responses API, a chamada falha.

Não é uma falha dura: o `except` faz 6 tentativas com `sleep(1)` e depois cai no fallback JSON
manual via `complete()`, que funciona. Mas custa ~6 s de espera morta **por chamada de
verificação**, e o caminho degradado passa despercebido (só warning no log).

**Só a verificação independente (`verify_deliverable`) usa `structured()`** — as 5 chamadas de
estruturação do entregável usam `complete()` + parse tolerante, e não passam por aqui. Verificar na
UAT de T14 se o veredito do quality gate vem pela Responses API ou pelo fallback.

### 🟡 RK-3 · Fim do fallback (R5)

Sem `FallbackProvider`, uma indisponibilidade do Azure deixa de ser absorvida e vira fase
degradada. É o comportamento pedido (transparência sobre resiliência), registrado aqui para não
virar surpresa.

---

## 6.1 Dívidas assumidas

| ID | Dívida | Origem |
|---|---|---|
| **DV-1** | `hitl` continua com default `False` — o modo autônomo segue assumido no silêncio | D-4, para não quebrar a UI. Fecha quando o front passar a enviar `hitl` sempre |
| **DV-2** | `CREW_SYNTH_TEMPERATURE` existe e não tem efeito no deployment atual | D-5 + reasoning model |

---

## 7. Critérios de aceite

| # | Critério | Como verificar |
|---|---|---|
| A1 | Nenhum `os.getenv` com 2º argumento em `src/config.py` | `grep -c 'os.getenv([^)]*,' src/config.py` = 0 |
| A2 | Nenhum literal de modelo/provider fora de `config.py` | `grep -rn 'ollama\|qwen3\|gpt-4o-mini\|claude-opus\|innovation-crew' src/` só em comentários |
| A3 | Boot sem env obrigatória falha listando **todas** as faltantes | teste de unidade |
| A4 | POST sem `squad` ⇒ `422`. `hitl` ausente ⇒ `200` (DV-1) | teste de rota |
| A5 | POST com `models` inválido ⇒ `422` **sem consumir vaga** | teste que afirma o semáforo intacto |
| A6 | Provider desconhecido em qualquer caminho ⇒ erro, nunca Ollama | teste parametrizado sobre `_make_provider`, `_default_model`, `build_provider`, `active_model` |
| A7 | Falha de fetch do secret derruba o boot | teste com fetch mockado lançando |
| A8 | `models_effective` gravado e legível em `GET /sessions/{sid}` | teste de integração |
| A9 | Suíte verde: 22 arquivos | `pytest` |
| A10 | Nenhuma mensagem de erro de config ecoa valor | revisão + teste sobre o texto da exceção |
| A11 | `GET /squad/models` não toca `localhost:11434` com Azure configurado | teste que falha se houver chamada ao `/api/tags` |
| A12 | **Entregável não-degradado numa sessão real** com Azure nas fases e na síntese | UAT (T14): `degraded=false`, `panel_ok == panel_total`, nenhum slot `"não disponível"` |

> ⚠️ **A2/A6 exigem verificação por mutação, não por amostra.** O padrão "cai em Ollama" aparece em
> **cinco** sites distintos (R3); provar um e declarar a classe fechada é precisamente o erro que a
> lição registrada no projeto adverte. Cada site tem teste próprio.

---

## 8. Rastreabilidade com o documento

| Requisito | Achado do doc |
|---|---|
| R1 | G9 (fallback silencioso de squad) — resolvido no lado da API |
| R4 | **G7** (spec inválido responde 200 e degrada em silêncio) · sugestão **S4** |
| R2/R6 + D-5 | **Fecha F1** (entregável vazio: `CREW_SYNTH_PROVIDER` caía em ollama@localhost no Fargate). Verificado por A12 |
| R9 | Consequência de D-5: o catálogo para de sondar um Ollama que não existe |
| R2.4 | Contexto de **G3** (`MAX_CONCURRENT_SESSIONS` passa a ser decisão declarada) |
| — | **G6** (`models` nunca enviado pelo front) permanece aberto: é do front, fora do escopo |
