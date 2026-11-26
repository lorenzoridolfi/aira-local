---
tipo: chaves
tags: [chaves, verificacao, v4]
aliases: [Chaves da verificação, quality_gate, quality_gate_enabled, quality_gate_rubric, Verificação final]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/domain/readout_bundle.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/routing.py
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/web/src/features/aira-squad/studio/compose/sections/QualityGateSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/api-ai-squad/docs/decisions.md (MAP-3, AD-25)
---

# Chaves da verificação

A [[verificacao]] final é configurada por squad, no bloco **Verificação** do plano do Squad Studio, e gravada na versão do squad. Quem lê é o motor `graph`, ao montar o [[entregavel|entregável]]. Algumas chaves que a tela mostra vêm do motor antigo e não são gravadas na v4; outras não estão em tela nenhuma e vêm do ambiente. O resultado é o [[veredito]].

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo · 🪦 saiu (só no motor antigo). Nada nesta nota é exclusivo da branch `flint-squad-studio`: a verificação (AD-25) já está na `develop`.

## Configuração

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Verificação final** (interruptor) | `squad_version.quality_gate_enabled` | motor `graph` (entregável); Studio | ✅ | liga o juiz, a ancoragem, os dentes e o reparo; default desligada. Não declarada na tela = desligada |
| **Critério** | `squad_method` com `link_kind='quality_gate_rubric'` → `method_version.body` publicado; no corpo do squad, `quality_gate_rubric` (slug) | motor `graph`; Studio | ✅ | a rubrica de domínio (um [[metodo]] do acervo). **Dimensões padrão** = sem rubrica: o juiz usa as seis dimensões canônicas. O Studio só grava o critério com a verificação ligada |
| **Nível do juiz** | não gravado | ninguém na v4 | 🪦 | era o esforço de raciocínio do juiz no motor antigo |
| (nenhum) | `squad_version.quality_gate_judge_model` | motor `graph` (roteamento do juiz) | 🟡 | modelo próprio do juiz; o admin não o grava (é herdado da versão anterior). Vazio = o juiz roda no deployment do orquestrador, o mesmo da síntese |
| **Julgamentos** | não gravado; vem de `DELIVERABLE_GATE_SAMPLES` (ambiente) | motor `graph` | 🟡 | quantas vezes o juiz julga; default 1. Mais de um: maioria, o mais severo desempata |
| **Conferir as fontes das afirmações** | não gravado; fixo ligado no motor | motor `graph` | 🟡 | a ancoragem roda sempre que a verificação está ligada; desmarcar na tela não muda nada |
| (nenhum) | `DELIVERABLE_GATE_JSON_SCHEMA` (ambiente) | motor `graph` | ✅ | juiz com esquema estrito, com leitura de texto como reserva; default ligado |
| (nenhum) | `DELIVERABLE_SYNTH_MAX_TOKENS` (ambiente) | motor `graph` | ✅ | teto de saída de cada chamada de estruturação, juiz e ancoragem; default 4000 |
| (nenhum) | `DELIVERABLE_PRIOR_SECTION_MAX_CHARS`, `DELIVERABLE_PRIOR_MAX_CHARS` (ambiente) | motor `graph` | ✅ | quanto do material das fases o juiz e a ancoragem recebem; defaults 5000 e 24000 |

## O que o veredito devolve

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| selo (**Verificado**, **Verificado com ressalvas**, **Reprovado na verificação**) | `orch_artifact.content.data.verificacao.veredito` (passo `DELIVERABLE`) | sala | ✅ | `pass`, `pass-com-ressalvas`, `fail`, derivado por regra |
| rubrica com pontos de cor | `…verificacao.dimensoes[]` | sala | ✅ | `{dimensao, status, observacao, severidade}` |
| **O que corrigir** | `…verificacao.itens[]` | sala | ✅ | `{severidade, item, citacao}` |
| chips de fonte do entregável | `…verificacao.claims[]` | sala (`SourceChips`) | ✅ | afirmações-chave com `suporte` e `fonte` |
| (seção some) | `…verificacao.ok` | sala | ✅ | `false` = juiz indisponível; a seção não aparece |
| (nenhum) | `…verificacao.veredito_llm` | auditoria | ✅ | o julgamento livre do juiz, só justificativa |
| (nenhum) | `…verificacao.itens_alta`, `itens_alta_grounding`, `itens_rebaixados`, `citacoes_conferiveis`, `corpus_grounding_cortado`, `claims_rebaixadas_por_corte`, `amostras_perdidas`, `amostras_perdidas_motivo`, `amostras_relidas`, `vereditos_por_amostra`, `itens_por_amostra` | auditoria | ✅ | os contadores que tornam o selo auditável |
| aviso de degradação | `…data.degradacao.motivo`, `DeliverableArtifactContent.degraded`/`degraded_reason` | sala | ✅ | o motivo da reprovação que sobrou depois do reparo |

## As três camadas do PRD

| Camada | Hoje na v4 | Estado |
|---|---|---|
| 1 · Contrato de fase, sempre | só a saúde da fase (respostas ok de esperadas) | 🎯 ver [[contrato-de-fase]] |
| 2 · Verificação final, quando o squad liga | juiz, rubrica, ancoragem, dentes, um reparo, veredito por regra | ✅ sem a cadeia de objetivo |
| 3 · Rubrica por tipo de trabalho | rubricas por tipo de entregável no acervo; nada por forma de interação | 🎯 |

> [!example]- Para devs e agentes de IA
> - Leitura: `SqlAlchemyDeliverableCatalog.load` (`infrastructure/persistence/deliverable_catalog.py`) monta o `ReadoutBundle` com `gate=GateConfig(enabled, judge_model)` e `rubric` (`_rubric`: `squad_method.link_kind = 'quality_gate_rubric'` → método visível → `method_version.body` publicado, cru).
> - Escrita: admin `SquadBody.quality_gate_enabled`, `quality_gate_rubric` (`admin/domain/entities.py`; `PanelSquadIn` no compat). `quality_gate_judge_model` é `InheritedValues`: nunca entra no corpo (nenhuma rota revela nem deixa escolher o modelo).
> - Studio: `salvar-fases-v3.ts` (`quality_gate_enabled: gate?.enabled ?? false`, `quality_gate_rubric: gate?.enabled ? gate.rubric : null`); `QualityGateSection.tsx` desenha também `judgeLevel`, `samples`, `grounding`, que não saem do navegador.
> - Ambiente (`app/bootstrap/settings.py`): `DELIVERABLE_GATE_SAMPLES` (1), `DELIVERABLE_GATE_JSON_SCHEMA` (true), `DELIVERABLE_SYNTH_MAX_TOKENS` (4000), `DELIVERABLE_PRIOR_SECTION_MAX_CHARS` (5000), `DELIVERABLE_PRIOR_MAX_CHARS` (24000), `DELIVERABLE_PRIOR_FOCUS` (true), `DELIVERABLE_WAVE_CONCURRENCY` (4), `LLM_MODEL` (resolve o `quality_gate_judge_model`, MAP-3). `gate_grounding` é campo de `DeliverableSettings` sem env (sempre `True`).
> - Tri-estado do motor antigo (bloco ausente × `ativa: false`) não existe na v4: o banco só tem ligado ou desligado.
