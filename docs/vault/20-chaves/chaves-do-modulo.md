---
tipo: chaves
tags: [entregavel, v4]
aliases: [Chaves do módulo, Chaves do componente, Campos da estrutura, deliverable_layout, meta.forma]
data: 2026-11-03
versao: v4
fontes:
  - docs/handoff-backend/39-contrato-por-componente-no-v4.md (AD-36, v4_0018, a criar)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-37, v4_0023, a criar)
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/contexto.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0013_squad_deliverable_layout.py
  - apps/api-ai-squad/scripts/seed_readouts.py
  - apps/api-ai-squad/docs/decisions.md (AD-25)
  - apps/api-ai-squad-old/crew_data/library/visual-artifacts/readout-opportunity-committee.layout.json
  - apps/web/src/mocks/modulos-corpus.json
  - apps/web/src/features/aira-squad/readout-modules/registro.ts
  - apps/web/src/features/aira-squad/studio/deliverable/TemplateDetail.tsx
---

# Chaves do componente (módulo)

O [[modulo|componente]] é a menor peça do [[entregavel]]: o contrato que a síntese preenche e o bloco que o desenha. Ele não se edita na tela: o contrato vai vir do corpus 🎯 e o bloco mora no código do front. O que o autor edita é a **Estrutura** do squad, na aba **Entregável** do Squad Studio: o nome, o cabeçalho, as abas e os componentes de cada aba.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/39-contrato-por-componente-no-v4.md` (o componente no banco e a montagem) e `40-estrutura-do-entregavel.md` (o nome, a conferência ao salvar e o catálogo).

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu.

## O componente

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (o slug, na ficha) | `visual_artifact.path` = `library/visual-artifacts/modulos/<slug>/contrato.json`, `category = 'modulo'` | admin (conferência ao salvar), motor, catálogo | 🎯 | A identidade do componente; o slug é a pasta do corpus |
| Prévia (o exemplo desenhado) | `visual_artifact_version.context_schema` | motor (monta o contrato da síntese); Studio pelo catálogo | 🎯 | O contrato: o pedaço do dado que o componente possui. `{}` é válido (componente que só relê dado de outro, ou que o motor preenche) |
| (sem campo) | `visual_artifact_version.html` | ninguém | 🎯 | Vazio por definição: quem desenha é o front |
| `_opcionais` no contrato | dentro do `context_schema` | motor | 🎯 | Caminhos que podem ficar vazios sem contar como falta; somados e postos à frente na montagem |
| `_regras` no contrato | dentro do `context_schema` | ninguém | 🪦 | Descartadas na montagem; valem as regras embutidas do motor |
| Nome, descrição | só na fixture do front (`modulos-corpus.json`) | Studio | 🟡 | Não estão no banco |
| Origem (método, orquestrador, sistema) | só na fixture do front | Studio (agrupamento e revisão) | 🟡 | Ver a régua em [[modulo]] |
| Modos, dependências, capacidade | só na fixture do front | Studio | 🟡 | `modes`, `requer`, `capacidade` |
| Bloco que desenha | registro `MODULOS` do front | sala, Studio | ✅ | Chave = slug. Sem entrada no registro, o componente não aparece |

## A Estrutura do squad

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (a Estrutura inteira) | `squad_version.deliverable_layout` (JSON) | sala (desenho), Studio; motor 🎯 (montagem) | ✅ | `NULL` = não declarada: vale o template. Mudar a estrutura é versão nova do squad |
| **Nome da estrutura** | `deliverable_layout.nome` | Studio | 🎯 | Um nome por squad. Só espaços vira `null` |
| Cabeçalho (a linha fixa **Headline ·**) | `deliverable_layout.cabecalho` | motor 🎯, sala | ✅ | Obrigatório quando há estrutura; slug de um componente |
| Abas | `deliverable_layout.abas[]` com `value` e `label` | motor 🎯, sala | ✅ | `value` não se repete; `label` é o rótulo da aba |
| Componentes da aba | `deliverable_layout.abas[].modulos` | motor 🎯, sala | ✅ | Lista de slugs; um item que é lista é um grupo. Cada componente aparece uma vez só, contando o cabeçalho. Grupo vazio é recusado |
| (conferência ao salvar) | resolvedor de referências do admin | admin | 🎯 | Cabeçalho e cada componente precisam existir como componente no banco; senão 422 |
| Template do entregável | `squad_visual_artifact` com `link_kind = 'readout_template'` | motor (HTML e contrato de reserva), sala | ✅ | O ponto de partida. **Usar neste squad** copia cabeçalho, abas e componentes para a Estrutura |

## A forma gravada na sessão

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (o desenho da sessão) | `meta.forma` no dado do entregável (`orch_artifact` do passo do entregável) | sala | 🎯 | `{template, cabecalho, abas[{valor, rotulo, modulos}], origem: "squad"}`. Copiada na hora: mudar o squad depois não redesenha a sessão |
| (o squad de origem) | `meta.recipe` | sala (reconhece o tipo de documento) | ✅ | O `recipe_origin` do squad |

## Colunas sem dono

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (sem campo) | `squad_version.deliverable_modules` | ninguém hoje; o leitor do [[compositor]] 🎯 vai usá-la como reserva | 💤 | A escolha de componentes do modelo antigo |
| (sem campo) | `squad_version.deliverable_format` | ninguém | 💤 | `tela`, `documento`, `impressao`, `markdown`; padrão `tela` |
| (sem campo) | `squad_phase.deliverable_blocks` | ninguém | 💤 | O "a fase alimenta" do modelo antigo |

> [!example]- Para devs e agentes de IA
> **Decisões.** AD-25 (template e contrato do template, na develop); a criar (numeração da `docs/handoff-backend/42` §6): AD-36 🎯 (nota 39, `v4_0018`: componente como `visual_artifact` `modulo`, montagem, `meta.forma`, `readout_format="modulos"`); AD-37 🎯 (nota 40: `nome`, guardas do PUT nos dois caminhos, `/squad/v1/componentes`, migração e `seed_readouts --force-env`). `deliverable_layout` é da `v4_0013` (na develop); `deliverable_modules`, `deliverable_format` e `deliverable_blocks` são da `v4_0012` (na develop).
>
> **Formatos que não batem.** O banco grava `{value, label}` por aba (`DeliverableTabIn`, `DeliverableLayoutIn`); a `meta.forma` e os `readout-*.layout.json` do corpus usam `{valor, rotulo}`. O `layout.json` do corpus ainda tem `modulos` (a ordem de montagem antiga) e `apresentacao`, que a v4 não lê; o script de migração dos layouts 🎯 (nota 40 R12) vai copiar só `nome`, `cabecalho` e `abas`.
>
> **Regras.** `admin/domain/rules.py` vai ganhar `deliverable_layout_problems` e `layout_component_slugs` 🎯 (nota 40 R1, R2); resolvedor em `admin/infrastructure/persistence/references.py`. Montagem 🎯 na nota 39 §5.
