# Spec — Análise: geração de questionário via LLM (`POST /questionarios/gerar`)

**Feature slug:** `quali-questionario-gerar-analise`
**Escopo:** Análise (somente leitura/documentação — **não altera código**)
**Base da análise:** exclusivamente o código-fonte de `apps/api-personas-sinteticas-quali` (documentação e specs prévias **desconsideradas**, conforme solicitado)
**Data:** 2026-07-02

## Objetivo da análise

Documentar, passo a passo e ancorado no código-fonte, como o endpoint
`@router.post("/questionarios/gerar", response_model=RoteiroEstruturadoInput)` monta os blocos de
perguntas de um roteiro qualitativo usando LLM: da chegada da requisição HTTP até a resposta
estruturada validada. Nenhuma alteração de comportamento é proposta aqui — é um artefato de
entendimento.

## Escopo da análise

**Incluído:** rota, autenticação, contrato de entrada/saída, montagem de prompt, seleção de
provider/modelo, estratégia de structured output, retries/fallback, tratamento de erro e
dependências de configuração.

**Fora de escopo (por serem "somente análise"):** frontend que consome o endpoint, persistência
(o endpoint é efêmero e não escreve em banco), e propostas de refatoração.

---

## Mapa de artefatos (código-fonte)

| Papel | Arquivo | Símbolo |
| --- | --- | --- |
| Rota HTTP | `routes/questionarios.py` | `gerar_questionario` (`@router.post("/questionarios/gerar")`) |
| Montagem do router | `main.py:54` | `include_router(questionarios.router, prefix="/personas", dependencies=_auth)` |
| Guard de auth | `auth_dependency.py:41` | `get_current_user` (header `x-user-sub`) |
| Resolução de user_id | `auth_dependency.py:54` | `get_current_user_id` |
| Contrato de entrada | `schemas.py:109` | `GerarQuestionarioPayload` |
| Contrato de saída | `schemas.py:88` / `schemas.py:73` | `RoteiroEstruturadoInput` / `BlocoRoteiroInput` |
| Service de geração | `services/questionario.py` | `gerar_questionario`, `_montar_user_prompt`, `SYSTEM` |
| Ponte para o LLM | `services/camada_helper.py` | `make_camada` |
| Provider LLM | `infra/llm_client.py:40` | `get_llm_provider`, `LLMProvider`, `is_reasoning_model` |
| Structured output | `camada_psicografica.py:303` | `CamadaPsicografica._llm_structured` |
| Chamada de chat crua (fallback) | `camada_psicografica.py:~230` | `CamadaPsicografica._llm_chat` |

---

## Diagrama de sequência

```mermaid
sequenceDiagram
    autonumber
    actor Cliente
    participant GW as Gateway (x-user-*)
    participant Route as routes/questionarios.py
    participant Auth as auth_dependency
    participant Prov as get_llm_provider
    participant Svc as services/questionario.py
    participant Camada as CamadaPsicografica._llm_structured
    participant LLM as OpenAI / AzureOpenAI

    Cliente->>GW: POST /personas/questionarios/gerar<br/>{objetivo, grupo_nome?, contexto?}
    GW->>Route: encaminha + headers x-user-sub

    Note over Route,Auth: Passo 1 — Guard de router (dependencies=_auth)
    Route->>Auth: get_current_user(x-user-sub)
    alt x-user-sub ausente
        Auth-->>Cliente: HTTP 401 "Não autenticado"
    end
    Auth-->>Route: CurrentUser

    Note over Route: Passo 2 — Validação Pydantic (GerarQuestionarioPayload)
    alt objetivo vazio/ausente (min_length=1)
        Route-->>Cliente: HTTP 422
    end

    Note over Route,Prov: Passos 3-4 — Injeção de dependências
    Route->>Auth: get_current_user_id() [resolvido, NÃO usado]
    Route->>Prov: get_llm_provider()
    alt API key / endpoint não configurados
        Prov-->>Cliente: HTTP 422
    end
    Prov-->>Route: LLMProvider(client, model=gpt-4o)

    Note over Route,Svc: Passo 5 — Delegação
    Route->>Svc: gerar_questionario(objetivo, grupo_nome, contexto, provider)

    Note over Svc: Passos 6-9 — make_camada + montagem do prompt
    Svc->>Svc: SYSTEM (funil qualitativo) + _montar_user_prompt(...)
    Svc->>Camada: _llm_structured(messages, RoteiroEstruturadoInput)

    Note over Camada,LLM: Passo 10 — até 3 tentativas (temperature=0.0, timeout=60s)
    loop retry (máx 3)
        alt gpt-5+ e client.responses disponível
            Camada->>LLM: responses.parse(text_format=Roteiro...)
        else Chat Completions strict
            Camada->>LLM: chat.completions.create(response_format=json_schema strict)
        else parse nativo
            Camada->>LLM: beta.chat.completions.parse(...)
        end
        LLM-->>Camada: resposta (parsed | refusal | conteúdo)
        alt message.refusal presente
            Camada->>Camada: RuntimeError (recusa)
        end
    end

    Note over Camada,LLM: Passo 12 — Fallback na última tentativa
    opt todas as tentativas falharam
        Camada->>LLM: _llm_chat(json_mode=True) + instrução de schema
        LLM-->>Camada: JSON bruto
    end

    Note over Camada: Passo 13 — model_validate(RoteiroEstruturadoInput)
    alt validação/geração OK
        Camada-->>Svc: RoteiroEstruturadoInput
        Svc-->>Route: RoteiroEstruturadoInput
        Route-->>Cliente: HTTP 200 {blocos:[{titulo_bloco, perguntas[]}]}
    else exceção propagada
        Camada-->>Svc: raise
        Svc-->>Route: raise
        Route-->>Cliente: HTTP 502 "Falha ao gerar questionário: ..."
    end
```

---

## Fluxo de geração — passo a passo (ancorado no código)

### Passo 0 — Roteamento e prefixo
O router é montado sob `prefix="/personas"` (`main.py:54`), então a URL efetiva é
`POST /personas/questionarios/gerar`. É registrado **antes** do `personas.router` para não ser
capturado pela rota curinga `/{persona_id}` (comentário em `main.py:54`).

### Passo 1 — Autenticação (guard de router)
`dependencies=_auth` aplica `Depends(get_current_user)` (`main.py:49`). `get_current_user`
(`auth_dependency.py:41-44`) lê o header `x-user-sub`; se ausente, lança **HTTP 401**
(`"Não autenticado"`). O contexto vem do gateway (headers `x-user-*`).

### Passo 2 — Validação do payload de entrada
FastAPI valida o body contra `GerarQuestionarioPayload` (`schemas.py:109-114`):
- `objetivo: str` — **obrigatório**, `min_length=1` → corpo vazio/ausente resulta em **HTTP 422**.
- `grupo_id: Optional[str]` — rastreabilidade no front; **não usado** na geração.
- `grupo_nome: Optional[str]` — vira hint de público no prompt.
- `contexto: Optional[List[str]]` — nomes de arquivos, usados **apenas como hint textual de tema**.

### Passo 3 — Injeção de dependências do handler
`gerar_questionario` (`routes/questionarios.py:16-21`) resolve:
- `provider = Depends(get_llm_provider)` — ver Passo 4.
- `user_id = Depends(get_current_user_id)` — resolvido, mas **não repassado** ao service
  (observação em "Achados").

### Passo 4 — Seleção de provider e modelo
`get_llm_provider` (`infra/llm_client.py:40-74`):
- Lê `config.LLM_PROVIDER` (default `"openai"`) e `config.LLM_MODEL` (default `"gpt-4o"`).
- Lê `temperature`/`max_tokens`/`top_p` de `db.get_setting(...)` (defaults `0.8`/`4096`/`1.0`).
- Se `provider == "azure"`: exige `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT` e um deployment
  (o próprio `model`); faltando qualquer um → **HTTP 422**. Cria `AzureOpenAI`.
- Caso contrário (openai): exige `OPENAI_API_KEY` (senão **HTTP 422**); cria `OpenAI`.
- Retorna `LLMProvider(client, model, temperature, max_tokens, top_p)`.
  > Nota: `temperature/max_tokens/top_p` do provider **não** são usados por `_llm_structured`
  > (que tem `temperature` própria default `0.0`); só `client` e `model` chegam à geração.

### Passo 5 — Delegação ao service
A rota chama `questionario_service.gerar_questionario(payload.objetivo, payload.grupo_nome,
payload.contexto, provider=provider)` (`routes/questionarios.py:24-29`).

### Passo 6 — Construção da ponte com o LLM
`make_camada(provider)` (`services/camada_helper.py`) instancia
`CamadaPsicografica(client=provider.client, model=provider.model)`. `model` cai para `"gpt-4o"`
se vazio (`camada_psicografica.py:202-204`).

### Passo 7 — Montagem do prompt do sistema
Constante `SYSTEM` (`services/questionario.py:12-33`) instrui o modelo a atuar como especialista
em pesquisa qualitativa e produzir um roteiro em **estrutura de funil**:
1. bloco de aquecimento/empatização;
2. blocos de exploração principal derivados do objetivo;
3. bloco de encerramento (opcionalmente projetivo, "completar frases").
Impõe princípios: perguntas abertas e não-indutoras; linguagem leiga; ancoragem em experiência
concreta; um tema por pergunta; sem respostas/comentários/instruções ao entrevistador.

### Passo 8 — Montagem do prompt do usuário
`_montar_user_prompt(objetivo, grupo_nome, contexto)` (`services/questionario.py:36-59`):
- Sempre inclui `OBJETIVO DA PESQUISA` (com `objetivo.strip()`).
- Se `grupo_nome`: adiciona bloco `PÚBLICO/GRUPO ENTREVISTADO` pedindo calibração de vocabulário.
- Se `contexto`: adiciona `MATERIAIS DE CONTEXTO` juntando os nomes com `", "`.
- Fecha com instrução de formato: funil, **tipicamente 4 a 7 blocos**, quantidade de perguntas
  proporcional à profundidade (menos no aquecimento/encerramento), cada bloco com `titulo_bloco`
  curto e a lista `perguntas`.
As partes são unidas por `"\n\n"`.

### Passo 9 — Composição das mensagens
`messages = [{"role": "system", SYSTEM}, {"role": "user", <prompt do passo 8>}]`
(`services/questionario.py:76-79`).

### Passo 10 — Chamada com structured output
`camada._llm_structured(messages, RoteiroEstruturadoInput)` (`services/questionario.py:80`).
Em `_llm_structured` (`camada_psicografica.py:303-389`), com `retries=3`, `temperature=0.0`,
`timeout=60s`. Por tentativa, seleciona o caminho:
- **Responses API** — se `_is_responses_api_model(model)` (regex `gpt-(\d+)` com `>= 5`,
  `camada_psicografica.py:267-272`) **e** `client` tiver `.responses`: chama
  `client.responses.parse(..., text_format=RoteiroEstruturadoInput, reasoning={"effort":"low"},
  text={"verbosity":"low"})` e usa `output_parsed` (ou `model_validate(output_text)`).
- **Chat Completions strict** — caso contrário: monta `response_format` via
  `_strict_response_format` (json_schema strict, contornando bug de `additionalProperties` do
  SDK) e chama `client.chat.completions.create(...)`. `temperature` só é enviada se
  **não** for reasoning model (`is_reasoning_model`, `infra/llm_client.py:14-19`).
- **Parse nativo** — se `_strict_response_format` retornar `None`: usa
  `client.beta.chat.completions.parse(response_format=RoteiroEstruturadoInput)`.

### Passo 11 — Detecção de recusa e extração
Nos caminhos de chat (`camada_psicografica.py:362-369`): se `message.refusal` estiver presente →
`RuntimeError("LLM recusou a requisição: ...")`. Caso haja `message.parsed`, retorna-o; senão
faz `model_validate(_parse_json_response(content))`.

### Passo 12 — Retry e fallback final
Qualquer exceção na tentativa (`camada_psicografica.py:370-388`): se ainda há tentativas, dorme
`1s` e repete. Na **última** tentativa aciona o fallback: anexa ao último `user` a instrução
`"Responda APENAS com JSON válido seguindo este schema: <json_schema>"`, chama `_llm_chat(...,
json_mode=True)` (que força `response_format={"type":"json_object"}`) e faz
`model_validate(_parse_json_response(raw))`. Se tudo falhar, relança a última exceção.

### Passo 13 — Validação do schema de saída
O resultado é validado contra `RoteiroEstruturadoInput` (`schemas.py:88-90`):
`{ "blocos": [ ... ] }` com `min_length=1`. Cada `BlocoRoteiroInput` (`schemas.py:73-85`) exige
`titulo_bloco` (`min_length=1`) e `perguntas: List[str]` (`min_length=1`); o validator
`_strip_e_exigir_nao_vazio` remove perguntas em branco e falha o bloco se sobrar nenhuma.

### Passo 14 — Resposta HTTP / tratamento de erro
Se o service retorna, a rota devolve o `RoteiroEstruturadoInput` (serializado por FastAPI via
`response_model`) com **HTTP 200**. Qualquer `Exception` propagada é capturada em
`routes/questionarios.py:30-31` e convertida em **HTTP 502** com
`detail="Falha ao gerar questionário: <erro>"`. **Não há persistência** — o endpoint é efêmero.

---

## Contrato do endpoint (resumo)

**Request** `POST /personas/questionarios/gerar` (headers de gateway `x-user-sub` obrigatório):
```json
{ "objetivo": "string (obrigatório)", "grupo_id": "string?", "grupo_nome": "string?", "contexto": ["string"]? }
```

**Response 200** (`RoteiroEstruturadoInput`):
```json
{ "blocos": [ { "titulo_bloco": "string", "perguntas": ["string", "..."] } ] }
```

**Erros:** `401` (sem `x-user-sub`) · `422` (objetivo vazio / chave de API não configurada) ·
`502` (falha do LLM após retries/fallback).

---

## Casos de borda observados no código

- WHEN header `x-user-sub` ausente THEN **401** antes de tocar no LLM (guard de router).
- WHEN `objetivo` vazio/ausente THEN **422** (validação Pydantic `min_length=1`).
- WHEN API key do provider não configurada THEN **422** vindo de `get_llm_provider`.
- WHEN o LLM recusa a requisição THEN `RuntimeError` → **502**.
- WHEN structured output falha nas 3 tentativas THEN fallback JSON manual; se ainda falhar → **502**.
- WHEN modelo é `gpt-5+` mas o SDK não expõe `.responses` THEN cai no caminho Chat Completions
  (guard `hasattr(self.client, "responses")`, `camada_psicografica.py:322`).
- WHEN modelo é reasoning (`o1/o3/o4/gpt-5`) THEN `temperature` **não** é enviada.
- WHEN um bloco vier com perguntas só em branco THEN o validator falha a validação → **502**.

---

## Achados / observações (só análise, sem ação)

1. **`user_id` resolvido mas não usado:** `get_current_user_id` é injetado no handler
   (`routes/questionarios.py:20`) porém **não** é repassado a `gerar_questionario`. A geração é
   independente do usuário (efêmera). Custo: uma resolução de user_id (com cache) por request sem
   efeito na saída.
2. **`grupo_id` é inerte na geração:** documentado como rastreabilidade de front; não entra no prompt.
3. **`temperature/max_tokens/top_p` do provider são ignorados** na geração estruturada:
   `_llm_structured` usa `temperature=0.0` fixa e não passa `max_tokens`/`top_p`.
4. **Determinismo do funil não é garantido por schema:** o schema só exige `blocos>=1` com
   `titulo_bloco`/`perguntas` não-vazios; a estrutura de funil e a faixa "4 a 7 blocos" dependem
   apenas da aderência do LLM ao prompt, não são validadas em código.
5. **Toda falha vira 502 genérico:** 401/422 de auth/validação ocorrem antes; qualquer erro dentro
   do service (rede, recusa, schema inválido pós-fallback) colapsa em 502 sem distinção de causa.

---

## Cobertura de testes existente (referência de código)

`tests/test_questionario_route.py` cobre: caminho feliz 200, exceção do service → 502, objetivo
vazio → 422, e ausência de `x-user-sub` → 401 (o service é mockado; a lógica de `_llm_structured`
não é exercitada por esses testes de rota).

---

## Critério de conclusão da análise

- [x] Cada passo do fluxo mapeado a um arquivo/símbolo do código-fonte.
- [x] Contrato de entrada e saída derivado dos schemas Pydantic.
- [x] Estratégia de LLM (Responses API vs Chat strict vs parse nativo vs fallback) descrita.
- [x] Casos de borda e códigos HTTP identificados diretamente no código.
- [x] Nenhuma alteração de código proposta (escopo: análise).
