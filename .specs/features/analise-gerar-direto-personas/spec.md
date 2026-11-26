# Spec de Análise — `POST /gerar-direto` (geração de personas via SSE)

> **Tipo:** Análise (somente leitura do código-fonte). Não há implementação associada.
> **Fonte:** exclusivamente o código-fonte de `apps/api-personas-sinteticas-quali`. Nenhuma documentação foi considerada (conforme solicitado).
> **Data da análise:** 2026-07-02
> **Commit base:** branch `develop` @ `9a42b35d`

---

## 0. Escopo

Esta spec documenta, passo a passo, **o fluxo de geração de personas** acionado por `POST /gerar-direto` — desde a entrada HTTP até a persistência e o evento SSE final. Todo o conteúdo foi extraído **exclusivamente do código-fonte** de `apps/api-personas-sinteticas-quali`.

O endpoint gera **personas sintéticas** completas e as persiste, transmitindo o progresso via SSE. (A geração de questionário é responsabilidade de outro caminho do código — `services/questionario.py` e endpoints correlatos — e está **fora** desta análise.)

---

## 1. Identificação do endpoint

| Item | Valor |
|---|---|
| Método/rota | `POST /gerar-direto` |
| Handler | `gerar_direto` — `routes/personas.py:187` |
| Assinatura | `gerar_direto(payload: GeradorPayload, provider: LLMProvider = Depends(get_llm_provider), user_id: str = Depends(get_current_user_id))` |
| Resposta | `StreamingResponse(..., media_type="text/event-stream")` — Server-Sent Events |
| Serviço | `persona_service.gerar_direto_sse(...)` — `services/persona.py:389` |
| Natureza | Síncrono (`def`, não `async`) — o streaming é gerado por um generator Python |

### Payload de entrada — `GeradorPayload` (`schemas.py:36`)

| Campo | Tipo | Uso em `/gerar-direto` |
|---|---|---|
| `quantidade` | `int` | **Obrigatório de fato**; validado `1 ≤ q ≤ 20` |
| `instrucoes` | `str` | Nome automático do grupo + `tema` da narrativa/prompt de simulação |
| `grupo` | `Optional[str]` | Nome textual do grupo (se vazio, gerado a partir de `instrucoes`) |
| `grupo_id` | `Optional[str]` | UUID de grupo **já existente** (rastreabilidade); não cria grupo |
| `atributos` | `Optional[Dict]` | **Insumo central** — perfil demográfico/comportamental já editado pelo cliente |
| `contexto_produto` | `Optional[str]` | Contexto de fundo do produto/serviço |
| `perfil_personas`, `nome_grupo`, `tipo_publico` | `Optional` | Existem no schema mas **NÃO são repassados** por este endpoint |

### Dependências injetadas

- `get_current_user_id` (`auth_dependency.py:54`) → `user_id` (escopo de propriedade das personas).
- `get_llm_provider` (`infra/llm_client.py:40`) → `LLMProvider(client, model, temperature=0.8, max_tokens=4096, top_p=1.0)`.
  - `client`/`model` vêm de `config.LLM_PROVIDER`/`config.LLM_MODEL`; `temperature/max_tokens/top_p` de `db.get_setting(...)`.
  - **Observação de fidelidade:** `temperature/max_tokens/top_p` do provider **não** são propagados às chamadas LLM da camada — cada etapa usa temperatura própria fixa (ver §5).

---

## 2. Visão geral do fluxo (mapa de chamadas)

```
POST /gerar-direto  (routes/personas.py:187)
  └─ valida quantidade (1..20)                          # routes/personas.py:190
  └─ StreamingResponse(generate())                      # routes/personas.py:208
       └─ persona_service.gerar_direto_sse(...)         # services/persona.py:389
            ├─ ETAPA A: perfis básicos (1 chamada LLM + top-ups)
            │    └─ GeradorPersonas._gerar_perfis_basicos(...)   # gerador_personas.py:595
            │         └─ _gerar_lote(qtd)  →  camada._llm_structured(ListaPersonasV3, temp=0.5)
            │
            ├─ ETAPA B: construção por persona (loop, 1 thread por vez)
            │    └─ _worker_persona(...)                 # services/persona.py:171
            │         ├─ perfil_voz          (SEM LLM — estático)
            │         ├─ motivacao_jtbd      (SEM LLM — random)
            │         ├─ criar_narrativa                  → LLM call 1 (temp=0.7)
            │         ├─ gerar_personalidade_e_axiomas    → LLM call 2 (temp=0.4)
            │         ├─ gerar_conhecimento_e_ignorancia  → LLM call 3 (temp=0.5)
            │         ├─ gerar_ancoras_e_hierarquia_midia → LLM call 4 (temp=0.8)
            │         ├─ gerar_resumo_persona             → LLM call 5 (temp=0.5, tolerante a falha)
            │         ├─ gerar_prompt_simulacao (SEM LLM — template)
            │         └─ db.inserir_persona(...)          # db.py:566  (persiste)
            │
            └─ evento SSE "concluido" com [{id, nome}, ...]   # services/progress.py:136
```

**Total de chamadas LLM por requisição:** `1` (perfis, compartilhada) `+ 5 × quantidade` (construção por persona).

> **Não fazem parte deste fluxo** (verificado por busca de imports):
> - `generate_persona_flow.py` — script CLI autocontido, sem import no runtime da API. Suas funções `_gerar_atributos` (346), `_gerar_perfis_basicos` (472), `_gerar_prompt_simulacao` (940) são reimplementações paralelas, **não executadas** pelo endpoint.
> - `gerador_personas._gerar_atributos` (Etapa 1 / Briefing, linha 191) — pertence a `POST /gerar-atributos`, não a `/gerar-direto`. Aqui os `atributos` já chegam prontos do cliente.

---

## 2.1. Diagrama de sequência

Fluxo completo de uma requisição, do cliente à conclusão do stream. O loop `por persona` é **sequencial** (uma thread ativa por vez — ver §3).

```mermaid
sequenceDiagram
    autonumber
    actor Cli as Cliente (SSE)
    participant R as Router<br/>gerar_direto<br/>(routes/personas.py:187)
    participant S as Service<br/>gerar_direto_sse<br/>(services/persona.py:389)
    participant G as GeradorPersonas<br/>_gerar_perfis_basicos<br/>(gerador_personas.py:595)
    participant W as _worker_persona<br/>(services/persona.py:171)
    participant C as CamadaPsicografica<br/>(camada_psicografica.py)
    participant LLM as Provider LLM
    participant DB as db.inserir_persona<br/>(db.py:566)

    Cli->>R: POST /gerar-direto (GeradorPayload)
    R->>R: valida 1 ≤ quantidade ≤ 20
    alt fora do intervalo
        R-->>Cli: HTTP 400
    end
    R->>S: gerar_direto_sse(quantidade, instrucoes, atributos, contexto_produto, grupo_id, ...)

    Note over S: ETAPA A — perfis básicos
    S-->>Cli: SSE progresso (etapa "perfis", 0%)
    S->>G: _gerar_perfis_basicos(quantidade, atributos, contexto_produto)
    loop enquanto perfis incompletos (top-up ≤ 3×)
        G->>C: _llm_structured(ListaPersonasV3, temp=0.5)
        C->>LLM: chat/responses (structured)
        LLM-->>C: perfis do lote
        C-->>G: ListaPersonasV3
    end
    Note over S,G: heartbeat SSE fake_pct a cada 5s enquanto o future roda
    G->>G: _validar_e_corrigir_perfis (sem LLM)
    G-->>S: perfis[] (len == quantidade)
    alt PersonaCountError
        S-->>Cli: SSE erro · fim do stream
    end

    Note over S: ETAPA B — construção por persona (sequencial)
    loop para cada perfil i
        S->>W: Thread(_worker_persona, perfil, grupo_final, grupo_id)
        W->>C: perfil_voz (SEM LLM) + motivação JTBD (random)
        W->>C: criar_narrativa
        C->>LLM: LLM 1 (temp=0.7)
        W->>C: gerar_personalidade_e_axiomas
        C->>LLM: LLM 2 (temp=0.4)
        W->>C: gerar_conhecimento_e_ignorancia
        C->>LLM: LLM 3 (temp=0.5)
        W->>C: gerar_ancoras_e_hierarquia_midia
        C->>LLM: LLM 4 (temp=0.8)
        W->>C: gerar_resumo_persona (tolerante a falha)
        C->>LLM: LLM 5 (temp=0.5)
        W->>C: gerar_prompt_simulacao (SEM LLM — template)
        W->>DB: inserir_persona(uuid, nome, dados_completos, grupo, grupo_id, user_id)
        W-->>S: evento interno resultado {id, nome}
        S-->>Cli: SSE progresso (sub_etapa "concluida")
    end

    S-->>Cli: SSE concluido {quantidade, personas:[{id, nome}]}
```

> Diagrama renderizado inline (bloco mermaid). Para exportar em SVG/PNG, validar e tematizar, recomenda-se instalar a skill `mermaid-studio`.

---

## 3. Passo a passo — orquestração SSE (`gerar_direto_sse`, `services/persona.py:389`)

Assinatura: `gerar_direto_sse(quantidade, instrucoes, grupo=None, atributos=None, user_id=None, *, provider, grupo_id=None, contexto_produto=None)`.

Helper de emissão: `_sse(data)` (`persona.py:52`) → `data: <json>\n\n`.

| # | Passo | Referência | Detalhe |
|---|---|---|---|
| A1 | Instancia gerador | `persona.py:394` | `GeradorPersonas(make_camada(provider))`; `make_camada` (`services/camada_helper.py:5`) → `CamadaPsicografica(client=provider.client, model=provider.model)` |
| A2 | Resolve nome do grupo | `persona.py:395` | `grupo_final = grupo.strip()` ou `_gerar_nome_grupo(instrucoes)` (`persona.py:56`: até 4 palavras >3 chars, ou `"Grupo dd/mm/aaaa HH:MM"`). **Nome textual**, distinto de `grupo_id` |
| A3 | 1º evento SSE | `persona.py:397` | `calcular_progresso(0, quantidade, "perfis")` — `tipo:"progresso"`, `etapa:"perfis"`, `progresso_percentual:0.0`, `total_sub_etapas:8`, `total_etapas: quantidade*8` |
| A4 | Constantes de progresso | `persona.py:399-400` | `etapas_por_persona = len(ETAPAS_PADRAO) = 8`; `total_etapas = quantidade*8` |
| A5 | Gera perfis (background) | `persona.py:402-405` | `ThreadPoolExecutor(max_workers=1)` submete `_gerar_perfis_basicos(quantidade, instrucoes, atributos=atributos, contexto_produto=contexto_produto)` |
| A6 | Heartbeat de perfis | `persona.py:407-428` | Enquanto o future não termina: `time.sleep(5)` e emite progresso "falso" `fake_pct = min(7.0, tick*0.5)` (só visual; o progresso real da fase de perfis não é medido) |
| A7 | Coleta perfis | `persona.py:430` | `perfis = future.result()`; se `PersonaCountError` → emite SSE `{"tipo":"erro"}` e `return` (encerra o stream) |
| B1 | Loop por persona | `persona.py:438-452` | `for i, perfil in enumerate(perfis)`: cria `Thread(_worker_persona, ...)`, `start()`, drena a fila e `join()` |
| B2 | Drenagem da fila | `persona.py:443-451` | `q.get()`: `None`→fim; `_interno`+`resultado`→acumula `{id, nome}` em `personas_salvas` (não vai ao cliente); demais→`yield _sse(evento)` (progresso ao cliente) |
| C1 | Evento final | `persona.py:454` | `evento_concluido(personas_salvas, total)` (`progress.py:136`) → `{tipo:"concluido", progresso_percentual:100, quantidade, total_personas, mensagem, personas:[{id,nome}...]}` |

### Concorrência (observação de fidelidade)

Embora use `threading.Thread`, o loop **cria → drena → `join()` uma persona por vez** (`persona.py:438-452`). Há **uma thread ativa por vez**; a fila serializa os eventos. → **Execução efetivamente sequencial** entre personas (não há paralelismo real neste caminho).

### Tratamento de grupo

- `grupo_final` (nome) e `grupo_id` (UUID opcional) são passados **separados** ao worker e gravados em `db.inserir_persona(..., grupo=grupo_final, grupo_id=grupo_id)`.
- **Nenhum grupo é criado** neste fluxo (não há `db.criar_grupo`). Se `grupo_id=None`, a persona fica só com o nome em `grupo`.

---

## 4. Passo a passo — perfis básicos (`_gerar_perfis_basicos`, `gerador_personas.py:595`)

É a **Etapa 2** (o insumo `atributos` já veio pronto do cliente).

| # | Passo | Referência | Detalhe |
|---|---|---|---|
| P1 | Resolve `tipo_publico` | `gerador_personas.py:607-610` | De `atributos["tipo_publico"]`; se ausente/inválido, `_inferir_tipo_publico(atributos)`; grava de volta |
| P2 | Monta corpo do prompt | `gerador_personas.py:617-621` | Usa `atributos["_v3_briefing"]` se existir, senão `json.dumps(atributos)` — **os `atributos` do cliente viram o corpo do prompt** |
| P3 | Prompt `system` | `gerador_personas.py:623-629` | Inline: "Arquiteto de Dados e Estrategista de Personas Sênior…" |
| P4 | Função de lote (batching) | `gerador_personas.py:631-689` | `_gerar_lote(qtd_lote)` — monta `user` pedindo exatamente `qtd_lote` perfis (fidelidade estatística, consistência socioeconômica, `descricao`, `frase_axioma`, `contexto_produto` como fundo, DEI, curva normal 80/20) |
| P5 | Chamada LLM (por lote) | `gerador_personas.py:659-666` | `camada._llm_structured(messages=[system,user], response_model=ListaPersonasV3, temperature=0.5)`. Em exceção: `return []` |
| P6 | Parsing/normalização | `gerador_personas.py:671-689` | Achata `p.demografia`, injeta `frase_axioma/descricao/ganhos/dores/necessidades`, `atributos_comportamentais [{id,nome,valor}]`, `tipo_publico` e campos B2B se `is_b2b` |
| P7 | Reconciliação de contagem | `gerador_personas.py:691-712` | 1ª chamada `_gerar_lote(quantidade)`; enquanto faltar e `tentativas < PERSONA_TOPUP_MAX_TENTATIVAS(=3)`: top-up `_gerar_lote(faltam)`; se sobrar, trunca `[:quantidade]`; se ainda faltar → `raise PersonaCountError` |
| P8 | Validação determinística | `gerador_personas.py:715` | `_validar_e_corrigir_perfis(perfis, atributos)` (sem LLM) |
| P9 | Agregação de metadata | `gerador_personas.py:716-728` | `contexto_produto → p["contexto_produto_servico"]`; `p["atributos_definidos"] = atributos` (`resumo_grupo/nome_grupo` não são setados aqui neste fluxo) |

> `_gerar_lote` **não** é método de classe: é função **aninhada** em `_gerar_perfis_basicos` (é o ponto único de chamada LLM dos perfis).

---

## 5. Passo a passo — construção de cada persona (`_worker_persona`, `services/persona.py:171`)

Roda em thread, por índice `i`. `camada = make_camada(provider)` (nova instância por thread, `persona.py:187`). `nome = perfil.get("nome_completo", ...)`.
Sub-etapas e pesos de `ETAPAS_PADRAO` (`services/progress.py:9-18`): `perfis(8), voz(2), narrativa(18), personalidade_axiomas(20), conhecimento_ignorancia(18), ancoras_midia(20), resumo(10), prompt(4)`.

| # | Sub-etapa | LLM? | Referência | Método / modelo de resposta |
|---|---|---|---|---|
| 1 | `voz` — perfil de voz | Não (estático) | `persona.py:196-206` | `camada.perfil_voz(idade, genero, escolaridade, classe_social)` (`camada_psicografica.py:406`) |
| 2 | (motivação JTBD) | Não (random) | `persona.py:212-214` | `RandomizationUtil.randomize_list_field(_MOTIVACOES)` |
| 3 | `narrativa` | **Sim (call 1)** | `persona.py:217-218` | `criar_narrativa(...)` (`camada_psicografica.py:1474`) → `_llm_structured(RespostaTimelineV3, temp=0.7)` |
| 4 | `personalidade_axiomas` | **Sim (call 2)** | `persona.py:222-224` | Big Five `generate_psychological_profile()` (não-LLM) + `gerar_personalidade_e_axiomas(...)` (`:1726`) → `_llm_structured(PersonalidadeEAxiomasV3, temp=0.4)` |
| 5 | `conhecimento_ignorancia` | **Sim (call 3)** | `persona.py:231-232` | `gerar_conhecimento_e_ignorancia(...)` (`:1847`) → `_llm_structured(AnaliseConhecimentoEIgnoranciaV3, temp=0.5)` |
| 6 | `ancoras_midia` | **Sim (call 4)** | `persona.py:239-240` | `gerar_ancoras_e_hierarquia_midia(...)` (`:1956`) → `_llm_structured(AncorasEHierarquiaMidiaV3, temp=0.8)` |
| 7 | (monta `identidade` v3) | Não | `persona.py:254-269` | `metadata.version="3.0"`, `model_base=camada.model` |
| 8 | `resumo` | **Sim (call 5)** | `persona.py:272-277` | `gerar_resumo_persona(...)` (`:1120`) → `_llm_structured(GerarResumoV3, temp=0.5)`. **try/except — falha não bloqueia** |
| 9 | `prompt` — prompt de simulação | Não (template) | `persona.py:280-288` | `gerar_prompt_simulacao(...)` (`:632`) — concatena campos num system prompt. try/except silencioso |
| 10 | Persistência | — | `persona.py:321-324` | `db.inserir_persona(uuid4(), nome, datetime.now().isoformat(), dados_completos, grupo=grupo_final, user_id, grupo_id)` |
| 11 | Eventos de fim | — | `persona.py:326-338` | progresso `sub_etapa:"concluida"` + evento interno `{_interno, resultado, id, nome}` |
| 12 | Sentinela | — | `persona.py:351-352` | `finally: q.put(None)` |

**Tolerância a falhas:** falha em `resumo` (8) e `prompt_simulacao` (9) é engolida (try/except) — a persona ainda é salva. Falha nas etapas 3–6 (narrativa/personalidade/conhecimento/âncoras) **propaga** para o `except` do worker (`persona.py:340`): emite `sub_etapa:"erro"` e a persona **não é persistida** nem entra em `personas_salvas`.

### Invocação de baixo nível do LLM (`_llm_structured`, `camada_psicografica.py:303`)

- `gpt-5+` (SDK com `.responses`): `client.responses.parse(model, input, text_format=response_model, reasoning={"effort":"low"}, text={"verbosity":"low"}, timeout=LLM_TIMEOUT)` (`:322-333`).
- Demais: `client.chat.completions.create(...)` com `response_format` json_schema strict (`_strict_response_format`, `:340`) ou `client.beta.chat.completions.parse(...)` (`:361`).
- `temperature` só é enviada se **não** for reasoning model (`is_reasoning_model`, `infra/llm_client.py:14` — o1/o3/o4/gpt-5).
- `LLM_RETRIES = 3`; fallback final: `_llm_chat(json_mode=True)` + `_parse_json_response` + `model_validate` (`:376-388`).
- Constantes (`camada_psicografica.py:26-29`): `LLM_TIMEOUT=60`, `LLM_TEMPERATURE_DEFAULT=0.0`, `LLM_MAX_TOKENS=0` (não envia `max_tokens`), `LLM_RETRIES=3`.
- **Modelo:** `self.model = provider.model` (default `"gpt-4o"` se vazio, `:204`). **Sem streaming de tokens** do LLM — o streaming é apenas do SSE de progresso.
- **Origem dos prompts:** todos **inline (f-strings)** em `gerador_personas.py` e `camada_psicografica.py`. Não há diretório `prompts/` nem arquivo de "metodologia" carregado neste caminho.

---

## 6. Persistência e retorno

- **Única função de persistência:** `db.inserir_persona` (`db.py:566-579`) — cria `Persona(id, nome, criado_em, dados=json.dumps(dados_completos), grupo, grupo_id, prompt_simulacao=dados.get("prompt_simulacao"), user_id)` e `session.add(p)`. Não chama `db.criar_persona` nem `db.criar_grupo`.
- **`dados_completos`** (montado em `persona.py:290-319`) inclui: `identidade_completa, narrativa, personalidade, axiomas, conhecimento, mapa_ignorancia, perfil_basico, descricao_contextual, nome_grupo, resumo_grupo, contexto_produto_servico, ganhos, dores, necessidades, tipo_publico, atributos_comportamentais, atributos_definidos, motivacao_jtbd, arco_na_categoria, episodio_marcante_categoria, calibracao` e, opcionalmente, `resumo_persona` e `prompt_simulacao`.
- **Retorno ao cliente (SSE final):** apenas `{id, nome}` por persona salva (evento `concluido`); o objeto completo permanece no banco.

---

## 7. Validações, limites e constantes

| Regra | Valor / comportamento | Referência |
|---|---|---|
| Limite de quantidade | `1 ≤ quantidade ≤ 20` → senão HTTP 400 | `routes/personas.py:141,190` (`MAX_PERSONAS_POR_REQUISICAO=20`) |
| Top-up de contagem | até 3 tentativas; trunca excesso; `PersonaCountError` se não atingir | `gerador_personas.py:21,691-712` |
| Atributos comportamentais | máx. 5 (`attrs[:5]`) | `gerador_personas.py:152,178-179` |
| Validação de perfis | `_validar_e_corrigir_perfis` (determinística, sem LLM) | `gerador_personas.py:715` |
| Reasoning models | suprime `temperature`; gpt-5+ usa Responses API `reasoning.effort="low"` | `infra/llm_client.py:14`; `camada_psicografica.py:322-333` |
| Timeout LLM | 60s por chamada; 3 retries | `camada_psicografica.py:26,29` |

---

## 8. Eventos SSE emitidos (contrato de saída observado)

| `tipo` | Quando | Campos principais |
|---|---|---|
| `progresso` (`etapa:"perfis"`) | início + heartbeat da fase de perfis | `progresso_percentual, sub_etapa, sub_etapa_label, total_sub_etapas, total_etapas` |
| `progresso` (`etapa:"persona"`) | cada sub-etapa de cada persona | `persona_atual, total_personas, persona_nome, sub_etapa, sub_etapa_label, mensagem` |
| `progresso` (`sub_etapa:"concluida"`) | após persistir cada persona | `persona_atual, mensagem` |
| `progresso` (`sub_etapa:"erro"`) | falha na construção de uma persona (não persiste) | `mensagem` |
| `erro` | `PersonaCountError` ou exceção no generator/handler | `mensagem` |
| `concluido` | fim do stream | `quantidade, total_personas, mensagem, personas:[{id,nome}]` |

---

## 9. Achados / pontos de atenção (observações da análise, sem prescrição)

1. **Concorrência aparente:** o loop por persona é sequencial apesar do uso de threads (§3).
2. **Config de LLM parcialmente ignorada:** `temperature/max_tokens/top_p` do `LLMProvider` não chegam às chamadas da camada; cada etapa usa temperatura fixa própria (§1, §5).
3. **Progresso da fase de perfis é fictício** (heartbeat `fake_pct`), não reflete o avanço real (§3-A6).
4. **`grupo_id` não é validado/criado** — assume-se pré-existente; sem ele a persona fica órfã de grupo estruturado (§3).
5. **Falhas silenciosas** em `resumo` e `prompt_simulacao` podem gerar persona persistida sem esses campos (§5).
6. **Código morto no caminho:** `generate_persona_flow.py` e `gerador_personas._gerar_atributos` não participam deste fluxo (§2).
