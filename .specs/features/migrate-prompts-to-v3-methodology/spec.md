# Spec: Migração dos Prompts/LLM para Metodologia v3

**Escopo:** Large — multi-component, ~6 arquivos principais, mudanças profundas nos prompts e schemas  
**Data:** 2026-06-25  
**Branch:** AIR-220-feat/personas-review

---

## Contexto

O arquivo `metodologia_testes/generate_persona_flow_v3.py` implementa a nova metodologia de geração de personas (revisão Eduardo, 19/05/2026). Este script é **autocontido** (não importa módulos do projeto) e serve como **spec executável** do fluxo desejado.

O sistema de produção (`services/persona.py` + `camada_psicografica.py` + `gerador_personas.py`) precisa ser atualizado para alinhar-se com a v3, mantendo a infraestrutura existente (SSE, persistência, multi-tenant, etc.).

---

## Diferenças Fundamentais: Produção Atual vs. v3

### 1. Fase 1 — Briefing (Atributos do Grupo)

| Aspecto | Produção Atual | v3 (Target) |
|---------|----------------|-------------|
| **Schema** | JSON livre (dicts) | Pydantic `PersonaSchema` com structured output |
| **Prompt** | Foco em categorias de atributos (comportamentais + demográficos com tags) | Prompt de Analista Demográfico + Estrategista; inclui `metadata.nome_grupo`, `resumo_grupo`, `contexto_produto_servico` |
| **Saída** | `{"categorias": [...], "tipo_publico": "..."}` | `PersonaSchema` com `metadata`, `demografia` (granular: regiões, bairros, gerações, presença_filhos), `atributos_comportamentais` (chave/valores), `b2b` |
| **Contexto produto** | Não existe como campo formal | Campo `contexto_produto_servico` explícito |
| **Localizações** | Lista simples de tags | Objeto `Localizacoes` com regiões, cidades, bairros |

### 2. Fase 2 — Perfis Demográficos Individuais

| Aspecto | Produção Atual | v3 (Target) |
|---------|----------------|-------------|
| **Schema** | `PerfilDemograficoB2C`/`B2B` (já usa structured output) | `PersonaIndividual` com sub-schemas: `DemografiaIndividual`, `Narrativa` (frase_axioma, descricao, ganhos, dores, necessidades), `AtributoPersona[]`, `B2BPersona` |
| **Prompt** | "Gerador de perfis demográficos realistas" | "Arquiteto de Dados e Estrategista de Personas Sênior" com regras de fidelidade estatística, DEI, normalidade 80/20 |
| **Ganhos/Dores/Necessidades** | Gerados em etapa posterior ou inline | Incluídos **na mesma chamada** da Fase 2 |
| **Atributos comportamentais** | Validados post-hoc por matching | Gerados como `[{chave, valor}]` na própria resposta |

### 3. Etapas por Persona (6N chamadas → reduzidas a ~5N merged)

| Etapa | Produção Atual (8 chamadas/persona) | v3 (5 chamadas/persona) |
|-------|-------------------------------------|------------------------|
| Perfil de voz | Estático (sem LLM) ✓ | Estático (sem LLM) ✓ |
| Narrativa | `criar_narrativa()` — 1 chamada | `_gerar_narrativa()` — 1 chamada (inclui `arco_na_categoria` e `episodio_marcante_categoria`) |
| Personalidade | `extrair_personalidade()` — 1 chamada | **Merged:** `_gerar_personalidade_e_axiomas()` — 1 chamada |
| Axiomas | `extrair_axiomas()` — 1 chamada | (incluído acima) |
| Conhecimento | `extrair_conhecimento()` — 1 chamada | **Merged:** `_gerar_conhecimento_e_ignorancia()` — 1 chamada |
| Mapa ignorância | Parte do `enriquecer_persona()` | (incluído acima) |
| Âncoras + Mídia | `enriquecer_persona()` — 1 chamada (3 sub-prompts) | **Merged:** `_gerar_ancoras_e_hierarquia_midia()` — 1 chamada |
| Resumo | `gerar_resumo_persona()` — 1 chamada | `_gerar_resumo_persona()` — 1 chamada (schema `GerarResumo` mais rico) |

**Resultado: de ~8 chamadas LLM por persona → 5 chamadas (redução de ~37%).**

### 4. Características Novas na v3

- **Motivação JTBD** (sem LLM): randomizada a partir de dicionário de motivações humanas
- **`arco_na_categoria`** na narrativa: 3 fases (passado/presente/tendência) com gatilhos biográficos
- **`episodio_marcante_categoria`** na narrativa: interação emocional com o tema
- **`lugares_invisiveis`** nas âncoras: 2 lugares mundanos com detalhe sensorial
- **`mania_domestica_bizarra`** e **`habito_nao_examinado`** nas âncoras
- **`conhecimento_pratico_cotidiano`** (3 itens) no conhecimento
- **`educacao_financeira`** no conhecimento
- **`analise_sintese`** na personalidade: explicação de como Big Five se manifesta
- **Scores OCEAN inteiros (1-10)** em vez de floats (0.0-1.0)
- **Structured output com Pydantic** em TODAS as chamadas (não apenas perfis)
- **Suporte a Responses API** (gpt-5+) com fallback para Chat Completions

### 5. O que NÃO muda

- Prompt de simulação final (`gerar_prompt_simulacao`) — montagem programática; será **ajustado** para consumir os novos campos mas a lógica de template permanece
- Infraestrutura SSE (`personas-sse.ts`, `services/persona.py:gerar_direto_sse`)
- Persistência (`db.inserir_persona`)
- Frontend (consome SSE de progresso — interface inalterada)
- Fluxo de arquivo (`gerar_de_arquivo_sse`) — será adaptado para usar os mesmos métodos novos

---

## Requisitos

### REQ-01: Atualizar Fase 1 (Briefing)
- Substituir prompt atual do `_gerar_atributos` pelo prompt v3
- Adotar schema `PersonaSchema` como output tipado (Pydantic structured output)
- Incluir campo `contexto_produto_servico` no input e output
- Manter compatibilidade com frontend (campo `atributos` continua existindo para preview)

### REQ-02: Atualizar Fase 2 (Perfis Demográficos)
- Substituir prompt de `_gerar_perfis_basicos` pelo prompt v3 com regras de fidelidade estatística e DEI
- Unificar Ganhos/Dores/Necessidades na mesma chamada (schema `PersonaIndividual`)
- Gerar atributos comportamentais como `[{chave, valor}]` diretamente na Fase 2

### REQ-03: Merge de Personalidade + Axiomas
- Unificar `extrair_personalidade()` + `extrair_axiomas()` em método único `gerar_personalidade_e_axiomas()`
- Adotar schema `PersonalidadeEAxiomas` com structured output
- OCEAN inteiro 1-10 (não float 0.0-1.0)
- Incluir campos novos: `analise_sintese`, `dimensao_intima_e_cultural`, `dimensao_politica`, `estilo_de_vida`

### REQ-04: Merge de Conhecimento + Ignorância
- Unificar `extrair_conhecimento()` + parte do `enriquecer_persona()` (mapa_ignorancia) em `gerar_conhecimento_e_ignorancia()`
- Adotar schema `AnaliseConhecimentoEIgnorancia`
- Incluir campos: `conhecimento_pratico_cotidiano`, `educacao_financeira`, justificativas biográficas nos tópicos

### REQ-05: Merge de Âncoras + Hierarquia de Mídia
- Unificar geração de âncoras e mídia em chamada única `gerar_ancoras_e_hierarquia_midia()`
- Adotar schema `AncorasEHierarquiaMidia`
- Incluir campos novos: `lugares_invisiveis`, `mania_domestica_bizarra`, `habito_nao_examinado`

### REQ-06: Atualizar Resumo
- Substituir prompt do `gerar_resumo_persona()` pelo da v3
- Adotar schema `GerarResumo` com campos adicionais

### REQ-07: Adicionar Motivação JTBD
- Implementar seleção aleatória de motivação (sem LLM) usando dicionário `_MOTIVACOES`
- Incluir `motivacao_jtbd` no dict acumulado da persona

### REQ-08: Atualizar Narrativa
- Substituir prompt de `criar_narrativa()` pelo da v3
- Adotar schema `RespostaTimeline` com `arco_na_categoria` e `episodio_marcante_categoria`

### REQ-09: Atualizar `gerar_prompt_simulacao`
- Adaptar template para consumir novos campos: arco_na_categoria, episodio_marcante, motivacao_jtbd, lugares_invisiveis, mania_domestica, habito_nao_examinado, analise_sintese, dimensoes íntima/política/estilo_vida, conhecimento_pratico_cotidiano
- Converter OCEAN de 1-10 para as mesmas descrições textuais (ajustar `_ocean_descr`)

### REQ-10: Structured Output Universal
- Implementar `_llm_structured()` na `CamadaPsicografica` com suporte a Responses API (gpt-5+) como fallback
- Todos os métodos de geração devem usar structured output (Pydantic) em vez de `_llm_chat` + `_parse_json`

### REQ-11: Compatibilidade de Dados
- Personas já salvas no banco (formato antigo) devem continuar sendo lidas pelo frontend e pelo prompt de simulação
- O `gerar_prompt_simulacao` deve tratar graciosamente campos ausentes (nullable)

---

## Riscos

| # | Risco | Impacto | Mitigação |
|---|-------|---------|-----------|
| R1 | **Regressão no prompt de simulação** — campos renomeados/reestruturados quebram o template | Alto | REQ-11: fallbacks para campos antigos; testes comparativos antes/depois |
| R2 | **Incompatibilidade de OCEAN (int 1-10 vs float 0.0-1.0)** — personas existentes usam floats | Médio | Normalizar no `gerar_prompt_simulacao`: detectar range e converter |
| R3 | **Structured output não suportado em Azure** (versão API antiga) | Médio | `_llm_structured` já prevê fallback para `json_mode` + parse manual (padrão v3) |
| R4 | **Aumento de tamanho do prompt de simulação** — novos campos podem exceder limites de token | Baixo | Manter `_bloco_opcional` — só injeta se houver dados; monitorar tamanho |
| R5 | **Merge de etapas muda granularidade do progresso SSE** — menos eventos para o frontend | Médio | Emitir sub-etapas sintéticas (ex: "personalidade+axiomas") em vez de 2 separadas; ajustar `ETAPAS_PADRAO` |
| R6 | **Responses API (gpt-5+) instável** — sem experiência em produção | Baixo | Feature flag / detecção automática por modelo; fallback gracioso |
| R7 | **Performance: prompts maiores = latência maior** | Baixo | Merges compensam: 5 chamadas vs 8; net positivo |

---

## Oportunidades

| # | Oportunidade | Benefício |
|---|-------------|-----------|
| O1 | **Redução de 37% em chamadas LLM** (8→5 por persona) | Menor custo, menor latência total |
| O2 | **Structured output em todas as etapas** | Elimina falhas de parse JSON, retry desnecessário, garante contrato tipado |
| O3 | **Qualidade superior dos prompts** | Prompts v3 são mais ricos, direcionais e com exemplos; geram output mais consistente |
| O4 | **Novos campos humanizadores** (mania, hábito não-examinado, lugares invisíveis, JTBD) | Personas mais realistas em entrevistas |
| O5 | **Pydantic schemas reutilizáveis** | Contratos claros entre camadas; validação automática; documentação implícita |
| O6 | **Preparação para gpt-5+** (Responses API) | Futuro-proof com suporte já codificado na v3 |
| O7 | **Ganhos/Dores/Necessidades na Fase 2** | Elimina drift entre contexto do grupo e valores individuais; mais coerente |

---

## Arquivos Impactados

| Arquivo | Tipo de Mudança |
|---------|----------------|
| `camada_psicografica.py` | **Rewrite parcial** — novos métodos merged, prompts substituídos, structured output |
| `gerador_personas.py` | **Atualização** — schema de Fase 1 e 2, validação |
| `schemas_personas.py` | **Adição** — novos schemas Pydantic (copiar/adaptar da v3) |
| `services/persona.py` | **Atualização** — `_worker_persona` ajustar para etapas merged; `ETAPAS_PADRAO` |
| `services/progress.py` | **Atualização** — nomes/contagem de sub-etapas |
| `infra/llm_client.py` | **Possível extensão** — suporte a Responses API |

---

## Estratégia de Implementação Recomendada

1. **Schemas primeiro** — criar todos os Pydantic models em `schemas_personas.py`
2. **Structured output** — implementar/atualizar `_llm_structured` na camada
3. **Fase 1 + Fase 2** — atualizar `gerador_personas.py` (menos dependências downstream)
4. **Etapas merged** — implementar os 3 métodos merged na `camada_psicografica.py`
5. **Narrativa atualizada** — substituir prompt
6. **Resumo atualizado** — substituir prompt
7. **Motivação JTBD** — adicionar helper estático
8. **Prompt de simulação** — adaptar template para consumir novos campos
9. **Progresso SSE** — ajustar `ETAPAS_PADRAO` e contagem
10. **Testes comparativos** — rodar v3 standalone vs produção nova e comparar quality

---

## Critérios de Aceite

- [ ] Todas as chamadas LLM por persona são ≤5 (excluindo Fase 1 e 2 que são 1+1)
- [ ] Structured output Pydantic em TODAS as etapas LLM
- [ ] Prompts idênticos (ou trivialmente equivalentes) aos do `generate_persona_flow_v3.py`
- [ ] Personas geradas incluem todos os campos novos (arco_na_categoria, motivacao_jtbd, etc.)
- [ ] Personas antigas continuam renderizando corretamente no frontend e no prompt de simulação
- [ ] Progresso SSE mantém UX funcional (barras de progresso, labels, percentuais)
- [ ] Fallback gracioso quando structured output falha (json_mode + parse manual)
- [ ] Nenhuma regressão no fluxo de arquivo (`gerar_de_arquivo_sse`)
