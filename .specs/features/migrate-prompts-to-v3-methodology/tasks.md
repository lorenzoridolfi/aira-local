# Tasks: Migração dos Prompts/LLM para Metodologia v3

**Spec:** [spec.md](spec.md)  
**Total:** 12 tarefas | 4 parallelizáveis  
**Estimativa:** ~4-6h de implementação

---

## ⚠️ ESTADO REAL (atualizado 2026-06-25)

**A migração v3 (T01–T12) JÁ FOI IMPLEMENTADA no commit `418b82f`** ("update(personas):
refactor of personas generation process"), que tocou camada_psicografica.py (+772),
gerador_personas.py, schemas_personas.py (schemas sob nomes `...V3`), db.py, services/persona.py
e services/progress.py. A `tasks.md` foi commitada com tudo `[ ]`, mas o código mudou junto —
os checkboxes nunca foram marcados. Investigação confirmou **T04–T12 = FEITAS** (5 chamadas LLM/persona,
schemas `...V3`, métodos merged, prompt de simulação com campos novos, `ETAPAS_PADRAO` merged).

**Trabalho real desta sessão (branch `feat/personas-metodologia-v3`):**
- ✅ **Fix do bug de serialização do front** (não estava na tasks.md): `ReviewAttributesView.handleGenerate`
  enviava `atributos` como `{id: label}` plano → backend ignorava os atributos editados. Agora usa
  `mapChipsToAtributos` → `{categorias:[{id,nome,atributos:[{id,nome,tags}]}]}`. Novo util + 6 testes vitest.
- ✅ **`_llm_structured` fallback**: `_llm_chat` ganhou `json_mode` e o fallback final força `response_format=json_object`.
- ✅ **Testes alinhados ao v3**: `test_progress.py` + `test_parallel_persona.py` (esperavam 11 etapas antigas)
  atualizados para as 8 etapas merged. 32 passed.
- ℹ️ Débito técnico pré-existente (NÃO tocado): métodos antigos (`extrair_personalidade` etc.) e cópias
  duplicadas de `_MOTIVACOES`/`RandomizationUtil` em camada_psicografica.py; bug de borda no OCEAN
  (`db._normalize_ocean`: score int `1` vira `1.0` em vez de `0.1` — ambíguo com float legado).

Status abaixo: **[x] = já feito em 418b82f**; itens desta sessão marcados no banner acima.

---

## Grafo de Dependências

```
T01 ─────────────────────────────────┐
T02 ──┐                              │
      ├── T04 ── T05 ── T06 ── T07 ──┼── T10 ── T11 ── T12
T03 ──┘                              │
T08 ─────────────────────────────────┘
T09 ─────────────────────────────────┘
```

`[P]` = parallelizável com outra tarefa do mesmo nível

---

## T01 — Schemas Pydantic (novos modelos v3)
**REQ:** REQ-01, REQ-02, REQ-03, REQ-04, REQ-05, REQ-06, REQ-08  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Copiar/adaptar todos os schemas Pydantic do `generate_persona_flow_v3.py` para `schemas_personas.py`. Modelos necessários:
- `PersonaSchema` (Fase 1 — briefing: Metadata, Demografia, Localizacoes, AtributoGrupo, B2BBriefing)
- `PersonaIndividual` + `ListaPersonas` (Fase 2 — perfis: DemografiaIndividual, Narrativa, AtributoPersona, B2BPersona)
- `RespostaTimeline` (etapa narrativa: EventoTimeline, Relacionamento, ContextoCultural, FaseArcoCategoria, EpisodioMarcante)
- `PersonalidadeEAxiomas` (merged: RespostaPsicologica + VisaoMundo + OceanBigFive)
- `AnaliseConhecimentoEIgnorancia` (merged: AnaliseConhecimento + RespostaMapeamentoConhecimento + ItemConhecimento + ItemIgnorancia + ItemCrenca)
- `AncorasEHierarquiaMidia` (merged: RespostaAncorasContexto + RespostaConsumoMidia + sub-models)
- `GerarResumo` (etapa resumo)

**Where:** `apps/api-personas-sinteticas-quali/schemas_personas.py`

**Depends on:** nenhuma

**Done when:**
- Todos os schemas importáveis sem erro
- `python -c "from schemas_personas import PersonaSchema, ListaPersonas, RespostaTimeline, PersonalidadeEAxiomas, AnaliseConhecimentoEIgnorancia, AncorasEHierarquiaMidia, GerarResumo"` passa

**Notes:**
- Manter schemas existentes (`BriefingB2C`, `BriefingB2B`, `PerfilDemograficoB2C`, `PerfilDemograficoB2B`) para não quebrar imports legados
- OCEAN como `int` (1-10) nos novos schemas
- Copiar `_MOTIVACOES` dict para um local acessível (pode ser no próprio `schemas_personas.py` ou helper)

---

## T02 — Structured Output na CamadaPsicografica  
**REQ:** REQ-10  
**Status:** [x]  <!-- feito em 418b82f -->  
**[P]** com T01

**What:** Atualizar o método `_llm_structured` da `CamadaPsicografica` para:
1. Suportar Responses API (gpt-5+) via `client.responses.parse` com fallback
2. Manter fallback para `client.beta.chat.completions.parse` (modelos atuais)
3. Fallback final: `_llm_chat` com `json_mode=True` + parse manual + `model_validate`

Implementar lógica idêntica ao `_llm_call_structured` do v3 (linhas 914-979), adaptada para usar `self.client` e `self.model`.

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py` (método `_llm_structured`, ~linha 200)

**Depends on:** nenhuma

**Done when:**
- `_llm_structured(system, user, schema_class, temperature)` retorna instância Pydantic validada
- Funciona com Azure OpenAI (provider atual em produção)
- Fallback para json_mode testável manualmente

**Notes:**
- Verificar se `infra/llm_client.py` precisa expor `client.beta.chat.completions.parse` — hoje pode estar encapsulado
- Adicionar helper `_is_responses_api_model(model)` no `infra/llm_client.py` ou na camada

---

## T03 — Motivação JTBD (helper estático)
**REQ:** REQ-07  
**Status:** [x]  <!-- feito em 418b82f -->  
**[P]** com T01, T02

**What:** Adicionar:
1. Dicionário `_MOTIVACOES` (copiar do v3, linhas 136-156)
2. Classe `RandomizationUtil` com `ensure_random_seed()` e `randomize_list_field()`
3. Função `generate_psychological_profile()` que gera Big Five randomizado (int 1-10)

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py` (ou novo helper `utils/randomization.py`)

**Depends on:** nenhuma

**Done when:**
- `RandomizationUtil.randomize_list_field(list(_MOTIVACOES.keys()))` retorna key válida
- `generate_psychological_profile()` retorna dict com 5 traits int 1-10

---

## T04 — Fase 1: Atualizar Briefing (gerador_personas._gerar_atributos)
**REQ:** REQ-01  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Substituir o prompt e lógica de `_gerar_atributos` em `gerador_personas.py`:
1. Novo system prompt ("Analista Demográfico e Estrategista de Pesquisa Sênior")
2. Novo user prompt com diretrizes de análise, referências de classe, regras de geografia
3. Usar `_llm_structured` com schema `PersonaSchema` em vez de `_llm_call` + parse JSON
4. Aceitar parâmetro `contexto_produto` (já existe no signature via kwargs)
5. Retornar `PersonaSchema` (Pydantic model) — adaptar callers para consumir o novo formato

**Where:** `apps/api-personas-sinteticas-quali/gerador_personas.py`

**Depends on:** T01, T02

**Done when:**
- `_gerar_atributos()` retorna instância `PersonaSchema` com todos os campos preenchidos
- Caller `services/persona.py:gerar_atributos()` adaptado para novo retorno
- Formato compatível com frontend (campo `atributos` para preview/edição no modal)

**Notes:**
- O frontend espera `categorias[].atributos[].tags[]` no modal de atributos — verificar se precisa adapter de `PersonaSchema` → formato legado para o endpoint `/gerar-atributos`
- Alternativa: manter endpoint `/gerar-atributos` com adapter, usar PersonaSchema internamente

---

## T05 — Fase 2: Atualizar Perfis Demográficos
**REQ:** REQ-02  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Substituir `_gerar_perfis_basicos` em `gerador_personas.py`:
1. Novo system prompt ("Arquiteto de Dados e Estrategista de Personas Sênior")
2. Novo user prompt com regras de fidelidade estatística, DEI, normalidade 80/20
3. Usar `_llm_structured` com schema `ListaPersonas`
4. Input: `PersonaSchema` (briefing da Fase 1) serializado como JSON
5. Output inclui Ganhos/Dores/Necessidades + AtributoPersona[] na mesma chamada

**Where:** `apps/api-personas-sinteticas-quali/gerador_personas.py`

**Depends on:** T01, T02, T04

**Done when:**
- `_gerar_perfis_basicos()` retorna `ListaPersonas` com N `PersonaIndividual`
- Cada persona tem `narrativa.ganhos`, `narrativa.dores`, `narrativa.necessidades` preenchidos
- Cada persona tem `atributos_comportamentais` como `[{chave, valor}]`

**Notes:**
- O resultado precisa ser convertido para dict flat (`perfil_basico`) para alimentar o `_worker_persona` — criar adapter `PersonaIndividual → dict`

---

## T06 — Etapa Narrativa (v3)
**REQ:** REQ-08  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Substituir `criar_narrativa()` na `CamadaPsicografica`:
1. Novo prompt ("Antropologia Digital e Narrativas Biográficas")
2. Usar `_llm_structured` com schema `RespostaTimeline`
3. Incluir novos campos: `arco_na_categoria` (3 fases), `episodio_marcante_categoria`
4. Injetar `perfil_voz.abstracao` no prompt como contexto de estilo narrativo

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py`

**Depends on:** T01, T02

**Done when:**
- `criar_narrativa()` retorna dict com `arco_na_categoria` (3 objetos) e `episodio_marcante_categoria`
- Timeline tem 5-8 eventos com substantivos próprios
- Schema validado via Pydantic

---

## T07 — Etapas Merged (Personalidade+Axiomas, Conhecimento+Ignorância, Âncoras+Mídia)
**REQ:** REQ-03, REQ-04, REQ-05  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Criar 3 novos métodos merged na `CamadaPsicografica`:

1. **`gerar_personalidade_e_axiomas(perfil, big_five)`**
   - Prompt merged do v3 (Bloco 1 + Bloco 2)
   - Schema: `PersonalidadeEAxiomas`
   - Recebe Big Five (int 1-10) como input fixo
   - Retorna: `{personalidade: {...}, axiomas: {...}}`

2. **`gerar_conhecimento_e_ignorancia(perfil_acc)`**
   - Prompt merged do v3
   - Schema: `AnaliseConhecimentoEIgnorancia`
   - Inclui: `conhecimento_pratico_cotidiano` (3 itens), `educacao_financeira`
   - Retorna: `{conhecimento: {...}, mapa_ignorancia: {...}}`

3. **`gerar_ancoras_e_hierarquia_midia(perfil_acc)`**
   - Prompt merged do v3
   - Schema: `AncorasEHierarquiaMidia`
   - Inclui: `lugares_invisiveis`, `mania_domestica_bizarra`, `habito_nao_examinado`
   - Retorna: `{ancoras: {...}, hierarquia_midia: {...}}`

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py`

**Depends on:** T01, T02, T06

**Done when:**
- Os 3 métodos existem e retornam Pydantic models validados
- Métodos antigos (`extrair_personalidade`, `extrair_axiomas`, `extrair_conhecimento`, `enriquecer_persona`) mantidos (não deletar — usados pelo fluxo de arquivo e legado) mas marcados como deprecated

---

## T08 — Atualizar Resumo (GerarResumo)
**REQ:** REQ-06  
**Status:** [x]  <!-- feito em 418b82f -->  
**[P]** com T07

**What:** Substituir prompt de `gerar_resumo_persona()`:
1. Novo prompt ("Arquiteto de Personas")
2. Usar `_llm_structured` com schema `GerarResumo`
3. Campo `identity` (não `identidade`) — ajustar mapeamento no db.py

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py`

**Depends on:** T01, T02

**Done when:**
- `gerar_resumo_persona()` retorna `GerarResumo` model
- Campo `identity` presente no output

---

## T09 — Atualizar `_montar_contrato_persona` (compatibilidade frontend)
**REQ:** REQ-11  
**Status:** [x]  <!-- feito em 418b82f -->  
**[P]** com T07, T08

**What:** Ajustar `db.py:_montar_contrato_persona` para tratar dados novos e antigos:
1. OCEAN: se valor > 1, dividir por 10 para normalizar para 0.0-1.0 (frontend espera floats)
2. `resumo_persona.get("identidade") or resumo_persona.get("identity")` — ambos paths
3. `vulnerabilidades_medos` e `detalhes_humanizadores`: tratar como string (v3) ou lista (legado)
4. Novos campos opcionais para o futuro (não bloqueia — frontend ignora extras)

**Where:** `apps/api-personas-sinteticas-quali/db.py` (~linhas 160-340)

**Depends on:** nenhuma (pode ser feita em paralelo, usa apenas conhecimento dos schemas)

**Done when:**
- Persona gerada com v3 renderiza corretamente no frontend (OCEAN bars, identity text, resumos)
- Persona legada continua renderizando sem regressão

---

## T10 — Atualizar `_worker_persona` (pipeline principal)
**REQ:** REQ-01 a REQ-08  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Reescrever `services/persona.py:_worker_persona` para usar o novo pipeline:
1. Perfil de voz (sem LLM) — sem mudança
2. Motivação JTBD (sem LLM) — **novo** (T03)
3. Narrativa — usar `criar_narrativa()` atualizado (T06)
4. Personalidade + Axiomas — usar `gerar_personalidade_e_axiomas()` (T07) com Big Five randomizado (T03)
5. Conhecimento + Ignorância — usar `gerar_conhecimento_e_ignorancia()` (T07)
6. Âncoras + Mídia — usar `gerar_ancoras_e_hierarquia_midia()` (T07)
7. Resumo — usar `gerar_resumo_persona()` atualizado (T08)
8. Prompt de simulação — chamar `gerar_prompt_simulacao()` (atualizado em T11)
9. Persistência — manter `db.inserir_persona()`

Atualizar `dados_completos` dict para incluir novos campos: `motivacao_jtbd`, `arco_na_categoria`, `episodio_marcante_categoria`, etc.

**Where:** `apps/api-personas-sinteticas-quali/services/persona.py`

**Depends on:** T03, T04, T05, T06, T07, T08

**Done when:**
- Pipeline executa 5 chamadas LLM por persona (não 8)
- Progresso SSE emite eventos em cada sub-etapa
- `dados_completos` contém todos os campos novos

---

## T11 — Atualizar `gerar_prompt_simulacao` (template)
**REQ:** REQ-09  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Adaptar o template do prompt de simulação para consumir campos novos:
1. **Bloco novo "Arco na categoria"** — passado/presente/tendência + episódio marcante
2. **Bloco novo "Motivação JTBD"** — chave + descrição
3. **Bloco "Âncoras"** — adicionar `lugares_invisiveis`, `mania_domestica_bizarra`, `habito_nao_examinado`
4. **Bloco "Conhecimento"** — adicionar `conhecimento_pratico_cotidiano`, `educacao_financeira`
5. **Bloco "Personalidade"** — adicionar `analise_sintese`
6. **Bloco "Valores"** — adicionar `dimensao_intima_e_cultural`, `dimensao_politica`, `estilo_de_vida` (novos nomes dos campos v3)
7. **OCEAN normalização** — `_ocean_descr()` aceitar tanto int 1-10 quanto float 0.0-1.0
8. Todos os novos blocos com `_bloco_opcional` (não injeta se dados ausentes — compatibilidade legado)

**Where:** `apps/api-personas-sinteticas-quali/camada_psicografica.py` (linhas 478-904)

**Depends on:** T07 (para saber o formato dos dados)

**Done when:**
- Prompt gerado com persona v3 inclui os novos blocos
- Prompt gerado com persona legada (campos ausentes) continua funcional sem blocos extras
- Tamanho do prompt não excede ~6000 tokens em caso típico

---

## T12 — Atualizar Progresso SSE (`ETAPAS_PADRAO`)
**REQ:** REQ-05 (risco R5)  
**Status:** [x]  <!-- feito em 418b82f -->

**What:** Ajustar `services/progress.py`:
1. Reduzir/renomear sub-etapas para refletir pipeline merged:
   - `perfis` → (mantém)
   - `narrativa` → (mantém)
   - `personalidade` → renomear para `personalidade_axiomas`
   - ~~`axiomas`~~ → remover (merged)
   - `conhecimento` → renomear para `conhecimento_ignorancia`
   - ~~`voz`~~ → manter (é estático, rápido — bom para UX)
   - ~~`ancoras`~~ + ~~`ignorancia`~~ + ~~`midia`~~ → unificar em `ancoras_midia`
   - `resumo` → (mantém)
   - `prompt` → (mantém)
2. Atualizar cálculo de `progresso_percentual` e `total_sub_etapas`
3. Verificar que o frontend aceita labels diferentes (é genérico via `sub_etapa_label`)

**Where:** `apps/api-personas-sinteticas-quali/services/progress.py`

**Depends on:** T10

**Done when:**
- Barra de progresso no frontend avança suavemente de 0 a 100%
- Labels exibidas fazem sentido ("Gerando personalidade e axiomas..." em vez de labels separadas)
- Nenhuma sub-etapa fica "parada" por tempo desproporcional

---

## Ordem de Execução Recomendada

```
Fase A (paralelo):  T01 + T02 + T03 + T09
Fase B (sequencial): T04 → T05
Fase C (paralelo):  T06 + T07 + T08
Fase D (sequencial): T10 → T11 → T12
```

**Tempo estimado por fase:**
- Fase A: ~1h (schemas são copy-paste adaptado; structured output é lógica curta)
- Fase B: ~1h (prompts são copiar da v3 + adaptar integração)
- Fase C: ~1.5h (3 métodos merged + prompts longos)
- Fase D: ~1.5h (integração + template + progresso)
