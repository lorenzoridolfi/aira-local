# Backend legado — aira-personas-back-main (referência histórica)

> ⚠️ **Documento de referência — revisado 2026-04-24.**
> O backend `aira-personas-back-main` (porta 5801) **ainda está presente** em `D:/Git/aira-sandbox/aira-personas-back-main/`. O frontend **não consome** nenhuma rota dele; o backend canônico usado hoje é `new-ux-ui/backend/` (porta 5802, FastAPI em evolução). O sunset formal do legado está registrado como intenção em [`plano-estrategico-backend.md §Decisão 3`](plano-estrategico-backend.md) e [`decisoes-pendentes.md §3`](decisoes-pendentes.md) — proposta: 30 dias após piloto do Plano 01 + Plano 04.
>
> Este doc é preservado como **referência do pipeline 5-camadas** que serve de base para o plano de modernização (ver [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md)) e dos schemas originais de `identity_core`.
>
> **Quando usar este doc:**
> - Entender o shape original de `identity_core` (5 camadas demográficas) que o Plano 01 está portando.
> - Consultar o fluxo temperature-por-camada (`0.0 → 0.2 → 0.7 → 0.2 → 0.3 → 0.2`) que informa a nova estratégia de routing LLM.
> - Referência de rotas do legado que não devem ser reusadas pelo FE atual (ver [`routes-map.md §12`](routes-map.md)).

---

## Stack do legado (snapshot)

- **Framework:** FastAPI + Uvicorn (Python).
- **Porta:** 5801 (legado, ainda disponível se o processo for iniciado manualmente — não é consumido pelo FE).
- **Banco:** SQLite local (`dados/settings.db`) — não será migrado; sandbox parte do zero.
- **LLM:** OpenAI SDK (configurável — Ollama/mistral-nemo por padrão).

---

## Rotas do legado (snapshot)

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/api/health` | Health check |
| GET/POST | `/api/settings` | Config do LLM (model, api_key, base_url) |
| GET | `/api/perguntas` | 27 templates de questionário |
| GET | `/api/personas` | Listar personas (resumo) |
| POST | `/api/personas` | Salvar persona manual |
| GET | `/api/personas/{id}` | Persona completa |
| DELETE | `/api/personas/{id}` | Deletar persona |
| POST | `/api/personas/gerar` | Gerar personas (SSE streaming) |
| POST | `/api/personas/gerar-preview` | Preview sem salvar |
| POST | `/api/personas/confirmar-preview` | Confirmar e salvar previews |
| GET/DELETE | `/api/personas/preview` | Gerenciar previews |
| PUT/DELETE | `/api/personas/preview/{id}` | Editar/deletar preview individual |
| POST | `/api/personas/interpretar-pesquisa` | Interpretar arquivo de pesquisa demográfica |
| POST | `/api/processar/arquivo` | Processar arquivo (PDF/JSON/texto) |
| POST | `/api/processar/respostas` | Processar respostas de questionário |
| POST | `/api/entrevistas/iniciar` | Iniciar entrevista com roteiro |
| GET | `/api/entrevistas/{id}/progresso` | Progresso da entrevista |
| GET | `/api/entrevistas/{id}/resultados` | Resultados paginados |
| GET | `/api/entrevistas/{id}/resultados-por-persona` | Resultados agrupados por persona |
| POST | `/api/entrevistas/{id}/sintetizar` | Síntese IA dos resultados |
| GET | `/api/entrevistas/{id}/pdf` | Exportar PDF |
| GET | `/api/entrevistas` | Listar entrevistas |
| DELETE | `/api/entrevistas/{id}` | Deletar entrevista |

---

## Estrutura de dados da persona (legado)

```text
persona.dados = {
  metadata: {
    version: "2.0",
    model_base: "mistral-nemo",
    last_updated: ISO timestamp,
    source: "geracao_automatica"
  },
  identity_core: {
    demographics: {
      idade, genero,
      localizacao: { pais, estado, cidade, bairro },
      socioeconomico: { renda_familiar, classe_social, nivel_educacional, ocupacao, cargo },
      contexto_familiar: { estado_civil, tem_filhos, numero_filhos, idade_filhos }
    },
    narrative_bio: {
      timeline: [{ ano, evento_tipo, descricao, impacto_emotional, axioma_formado }],
      eventos_chave: [],
      status_atual: string,
      relacionamentos_importantes: [{ nome, relacao, dinamica }],
      contexto_cultural: { geracao, referencias, slang_origem }
    },
    psychometrics: {
      ocean_big_five: { openness, conscientiousness, extraversion, agreeableness, neuroticism },
      estilo_comunicacao: { tom_base, faixa_formalidade, qualia },
      tomada_decisao: { tolerancia_risco, nivel_paciencia, estilo, racionalidade },
      valores_schwartz: []
    },
    axioms: {
      valores_centrais: [],
      anti_valores: [],
      declaracao_visao_mundo: string,
      principios_eticos: [],
      prioridades_vida: []
    },
    knowledge_domain: {
      expert_topics: [],
      intermediate_topics: [],
      ignorant_topics: [],
      learning_velocity: string,
      nivel_consciencia_marca: string,
      experiencia_previa: []
    }
  }
}
```

### Campos que não existem no legado

- **`objetivo`** — não existe em nenhum lugar do backend legado.
- **`descricao_perfil`** — existe apenas como campo auxiliar na geração (`descricao` no perfil básico, 1–2 frases), mas não é persistido de forma acessível.

---

## Fluxo de criação de personas (legado)

```text
1. Usuário envia instruções em linguagem natural
   POST /api/personas/gerar { quantidade: N, instrucoes: "..." }

2. LLM gera N perfis básicos (temp=0.0)
   → nome, idade, genero, cidade, profissao, classe_social, descricao, frase_axioma

3. Para cada perfil, constrói identidade completa em 5 camadas:
   a. extrair_demografia()     — temp=0.2
   b. criar_narrativa()        — temp=0.7
   c. extrair_personalidade()  — temp=0.2
   d. extrair_axiomas()        — temp=0.3
   e. extrair_conhecimento()   — temp=0.2

4. Monta identity_core com as 5 camadas
5. Salva no SQLite (id, nome, criado_em, dados JSON)
6. Retorna via SSE com progresso
```

---

## Gap de "Objetivo" (documentação original do refactor)

Notas originais que motivaram o planejamento do refactor. Todos os itens abaixo foram absorvidos em [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md) e [`plans/06-ai-attribute-suggestions.md`](plans/06-ai-attribute-suggestions.md); mantidos aqui como histórico do raciocínio.

### Contexto

O frontend precisava de atributos estruturados que hoje são derivados indiretamente do `identity_core`. O campo "Objetivo" da pesquisa/projeto influencia quais atributos são relevantes e como são gerados.

### Mudanças esperadas no backend-alvo

1. **Novo campo `objetivo`** no input de geração. Rota afetada: `POST /api/personas/gerar`.

   ```text
   // Atual
   { quantidade: int, instrucoes: string }

   // Esperado
   { quantidade: int, instrucoes: string, objetivo: string, descricao_perfil?: string }
   ```

   O `objetivo` descreve o propósito da pesquisa (ex.: "Entender hábitos de consumo de streaming em jovens adultos") e deve ser injetado nos prompts das 5 camadas.

2. **Objetivo influencia a geração de atributos.** O backend-alvo contextualiza os prompts de cada camada com o objetivo e gera atributos customizados relevantes (ex.: `plataformas_preferidas`, `horas_semanais_streaming`) em formato tabular.

3. **Nova rota para atributos.** Três opções discutidas no plano 06:
   - Opção A — `GET /api/personas/{id}/atributos` que formata atributos do `identity_core`.
   - Opção B — `POST /api/atributos/gerar` que recebe objetivo + personas e gera tabela.
   - Opção C — incluir atributos estruturados dentro do `identity_core` na geração (campo `attributes`).

4. **Objetivo e descrição no fluxo de criação.** Injetados como contexto em `_gerar_perfis_basicos()`, em cada camada do `CamadaPsicografica` e na geração de atributos customizados.

---

## Tabelas do banco do legado

| Tabela | Campos principais |
|--------|-------------------|
| `settings` | key, value |
| `personas` | id, nome, criado_em, dados (JSON) |
| `preview_personas` | id, perfil (JSON), criado_em |
| `entrevistas` | id, nome, arquivo_path, status, roteiro (JSON) |
| `respostas_entrevista` | id, entrevista_id, persona_id, bloco, pergunta, resposta |
| `sinteses_entrevista` | id, entrevista_id, bloco, sintese |
| `sinteses_perguntas` | id, entrevista_id, bloco, pergunta, sintese |

---

## Gap entre legado e necessidade do frontend (referência histórica)

Tabela redigida originalmente em 2026-04 como motivação do refactor. Todos os gaps aqui migraram para [`engenharia-reversa-backend.md §10`](engenharia-reversa-backend.md) com prioridades P0–P3 e para os 10 planos em [`plans/`](plans/).

| Necessidade do frontend | Estado no legado | O que falta (onde resolver) |
|------------------------|-------------------|-------------|
| Campo "Objetivo" na criação | Não existe | Plano 01 — injetar no prompt de geração; agora mapeado por `ReviewState.groupObjectives[]` |
| Descrição do perfil acessível | Existe só na geração, não persiste | Plano 01 — persistir no `identity_core.metadata` |
| Atributos estruturados para dataTable | Derivados indiretamente do `identity_core` | Plano 06 — endpoint dedicado `/attributes/suggest` |
| Atributos customizados por objetivo | Não existe | Plano 06 — vocabulário controlado por template |
| Listagem de atributos por persona | `GET /personas` retorna resumo fixo | Plano 01 — expor `attributes[]` por grupo |

---

## O que sobreviveu ao sunset

- **Shape `identity_core`** (5 camadas) → base do `PersonaProfile` canônico em [`engenharia-reversa-backend.md §3.1`](engenharia-reversa-backend.md) e em [`schemas.md §5`](schemas.md).
- **Pipeline 5-camadas** (demografia → narrativa → personalidade → axiomas → conhecimento, com temperatures `0.0 → 0.2 → 0.7 → 0.2 → 0.3 → 0.2`) → reimplementado em [`plans/01-persona-generation-pipeline.md`](plans/01-persona-generation-pipeline.md) sobre stack moderna (Instructor + BAML + LiteLLM + Temporal).
- **Templates de pesquisa** (5 .md com frontmatter YAML) → portados para `new-ux-ui/backend/templates/` + reconciliação de slugs FE↔BE em [`plans/02-template-reconciliation.md`](plans/02-template-reconciliation.md).

## O que foi descartado

- SQLite em `dados/settings.db` — substituído por Postgres + jsonb (ver [`plano-estrategico-backend.md §5`](plano-estrategico-backend.md)).
- Rotas `/api/personas/gerar-preview` + `/api/personas/confirmar-preview` — o novo fluxo é write-through com versionamento imutável (ver [`plano-estrategico-backend.md §9.6`](plano-estrategico-backend.md)).
- Schema em `persona.dados` com chaves em inglês (`identity_core`, `narrative_bio`) — novo schema usa nomes em PT-BR alinhados com o frontend (`narrativa`, `personalidade`, `axiomas`, `conhecimento`).
