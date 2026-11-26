---
name: visual-artifacts-index
type: index
---

# Artefatos Visuais — Índice

Artefatos visuais são templates HTML pré-montados, compostos por componentes atômicos de `engine/design-system/components/`. Há **duas categorias**, com donos diferentes:

- **Visual de método** — dono é o **método** (técnica). Cada método de `kind: technique` que tem visual declara `visual-artifact:` apontando para o seu template aqui. O nome do arquivo **bate com o nome do método**.
- **Readout de receita** — dono é a **receita**. Cada receita declara `readout-template:` apontando para o seu readout final aqui.

**Para usar (visual de método):** numa fase normal, o `designer-de-entregaveis` descobre os métodos-com-visual da fase via `library/knowledge/methods/INDEX.md` e usa o template apontado pelo `visual-artifact:` de cada um, populando os `{{PLACEHOLDERS}}` com o conteúdo do texto da fase validado.

**Para usar (readout de receita):** os readouts NÃO usam mais `{{PLACEHOLDERS}}`. São templates **Jinja** renderizados pelo motor (`engine/deliverable.py`): a síntese estrutura um JSON com o formato do contrato companheiro `readout-<receita>.context.json` (schema + exemplo, injetado no prompt de estruturação), o Python mescla a `meta` (data, time, pergunta, membros) e renderiza o template. Campos sem fonte viram `"não disponível"` — nunca inventados.

**Para expandir:** ao adicionar um método novo com output visual, seguir o processo em `INGEST.md` → seção `VISUAL ARTIFACT`.

---

## Visuais de método (dono = método)

| Artefato | Método dono | Componentes usados |
|---|---|---|
| `affinity-diagram.html` | `methods/affinity-diagram.md` | page-header · section-header · author-legend · cluster-header · card-idea · badge · highlight-block |
| `brainstorming.html` | `methods/brainstorming.md` | page-header · section-header · author-legend · cluster-header · card-idea · badge |
| `problem-definition.html` | `methods/problem-definition.md` | page-header · section-header · hmw-block · two-column · card-criteria · card-persona |
| `decision-matrix.html` | `methods/decision-matrix.md` | page-header · section-header · score-bar · matrix-table · highlight-block |
| `prototype-testing-plan.html` | `methods/prototype-testing-plan.md` | page-header · section-header · highlight-block · timeline-row |
| `swot-analysis.html` | `methods/swot-analysis.md` | page-header · section-header · two-column (canvas) · highlight-block · badge |
| `stakeholders-map.html` | `methods/stakeholders-map.md` | page-header · section-header · highlight-block · SVG concêntrico inline |
| `business-model-canvas.html` | `methods/business-model-canvas.md` | page-header · section-header · CSS Grid 9 blocos |
| `wwwwwh.html` | `methods/wwwwwh.md` | page-header · section-header · grade 6 dimensões · highlight-block |
| `fishbone-diagram.html` | `methods/fishbone-diagram.md` | page-header · section-header · SVG espinha de peixe inline · tabela de causas |
| `iceberg-model.html` | `methods/iceberg-model.md` | page-header · section-header · SVG iceberg inline · camadas CSS · highlight-block |
| `customer-experience-map.html` | `methods/customer-experience-map.md` | page-header · section-header · SVG curva de emoção inline · cards de etapa · highlight-block |
| `market-sizing.html` | `methods/market-sizing.md` | page-header · section-header · context-block · funil TAM-SAM-SOM CSS inline · highlight-block · collapsible · premissa-card · arm-grid |
| `fast-idea-generator.html` | `methods/fast-idea-generator.md` | page-header · section-header · highlight-block · challenge-grid · badge |
| `analogies-metaphors.html` | `methods/analogies-metaphors.md` | page-header · section-header · highlight-block · mapping-card (3 steps inline) · badge |
| `reframing.html` | `methods/reframing.md` | page-header · assumption-block · perspectivas por ator · reframe-cards (enquadramentos alternativos) · highlight-block (enquadramento escolhido) |
| `issue-tree.html` | `methods/issue-tree.md` | page-header · variant-badge · root-block · branch-grid (ramos MECE com sub-itens e marcação 80/20) · focus-block |
| `how-might-we.html` | `methods/how-might-we.md` | page-header · input-block (problema/insight de origem) · variant-grid (5 lentes d.school com test-badge) · highlight-block (pergunta sweet-spot escolhida) |
| `concept-card.html` | `methods/concept-card.md` | page-header · hmw-anchor (pergunta de origem) · concept-card (concept-header + description-block + dimension-grid: impacto · inovação · viabilidade) — bloco repetível por cluster |
| `empathy-map.html` | `methods/empathy-map.md` | page-header · section-header · persona-block · quadrant-grid (vê/ouve/pensa e sente/diz e faz) · pain-gain-grid · highlight-block (síntese) |
| `steep-pestel.html` | `methods/steep-pestel.md` | page-header · section-header · dimension-grid (6 dimensões S/T/E/A/P/L) · force-row (badge impacto + badge direção) · highlight-block (priorização) |
| `futures-wheel.html` | `methods/futures-wheel.md` | page-header · root-block (mudança central) · branch-grid (1ª ordem, badge de polaridade) · lista aninhada (2ª ordem) com chip (3ª ordem) · highlight-block (nós prioritários) |
| `backcasting.html` | `methods/backcasting.md` | page-header · highlight-block (futuro-alvo) · lista de condições · timeline-row invertida (marcos do horizonte distante ao presente) · kickoff-block (primeira ação) · highlight-block (stress-test) |
| `scenario-planning.html` | `methods/scenario-planning.md` | page-header · highlight-block (foco) · matrix-2x2 (eixos rotulados + 4 scenario-cards com narrativa e implicação) · highlight-block (apostas robustas) |
| `risk-matrix.html` | `methods/risk-matrix.md` | page-header · section-header · heat-grid 3x3 (probabilidade × impacto, banda baixo/médio/alto) · risk-table (registro e resposta) |
| `technology-impact-assessment.html` | `methods/technology-impact-assessment.md` | page-header · highlight-block (escopo) · affected-grid (grupos afetados) · dimension-grid (social/econômico/ético/ambiental, pretendido × não-pretendido) · highlight-block (síntese) |
| `tech-radar.html` | `methods/tech-radar.md` | page-header · ring-legend · SVG radar concêntrico (4 anéis × 4 quadrantes) · blip-table (registro) |
| `design-fiction.html` | `methods/design-fiction.md` | page-header · highlight-block (premissa) · format-tag · diegetic-frame (o artefato) · highlight-block (consequência revelada) · reaction-quote |
| `balancing-feedback-loop.html` | `methods/balancing-feedback-loop.md` | page-header · SVG de loop circular inline (Meta → Lacuna → Ação Corretiva → Nível Atual, badge "B") · context-block (exemplo) · highlight-block (onde aparece) |
| `reinforcing-feedback-loop.html` | `methods/reinforcing-feedback-loop.md` | page-header · SVG de loop circular inline (2 variáveis + variável externa tracejada, badge "R") · trajectory-block · highlight-block (limite) |
| `sensorial-brainstorming.html` | `methods/sensorial-brainstorming.md` | page-header · highlight-block (desafio) · sense-section ×5 (header colorido + postit-grid) · concept-grid (síntese, 1 conceito por sentido) |

> `kind: framework` e `kind: rubric` nunca têm visual.

## Readouts finais (dono = receita)

Cada receita tem seu readout específico — declarado no campo `readout-template` do frontmatter da receita. Recomendação e próxima ação são sempre obrigatórias; o resumo do processo é um bloco flexível, dimensionado ao que cada sessão revelou (ver `engine/session-primitives/synthesis.md`) — o que muda entre receitas é o vocabulário, as seções de contexto e os bastidores de cada workflow.

Os readouts compartilham um sistema de componentes: `_readout-base.css` (tokens + CSS dos componentes: page-header, author-legend, seções, highlight-block, collapsible, author-block, two-column) e `_readout.html` (macros Jinja: legend, verdict, recommendation, first_action, dissent, collapsible, footer). Cada readout faz `{% include %}` da base no `<style>` e `{% import %}` dos macros, mantendo só o CSS/markup específico da receita. Cada um tem um contrato companheiro `readout-<receita>.context.json` — o formato do JSON que a síntese do motor deve produzir. Atenção: nunca colocar `{{ }}`/`{% %}` com travessão ou aspas dentro de comentário HTML de doc — o Jinja parseia o comentário e quebra.

| Artefato | Receita dona | Contrato | Seções específicas |
|---|---|---|---|
| `readout-ideation-workshop.html` | `ideation-workshop` (e `-v2`/`-v3`) | `readout-ideation-workshop.context.json` | Navegador de 5 abas (CSS, sem JS): síntese · ideias · priorização (ranking + scatter impacto×viabilidade + matriz) · plano de ação · bastidores (crítica atribuível por lente) |
| `readout-decision-council.html` | `decision-council` | `readout-decision-council.context.json` | Veredito + mapa de posições (lente × aspecto) + bastidores (posições iniciais, peer review) |
| `readout-structured-debate.html` | `structured-debate` | `readout-structured-debate.context.json` | Score da tese + o que sobreviveu/caiu + registro por turno |
| `readout-synthetic-focus-group.html` | `synthetic-focus-group` | `readout-synthetic-focus-group.context.json` | Mapa de convergência + cards por stakeholder + bastidores da negociação |
| `readout-opportunity-committee.html` | `opportunity-committee` | `readout-opportunity-committee.context.json` | Brief de inovação + Mapa de Oportunidades (scatter impacto×esforço + matriz + cards com 5 lentes e parceiro sugerido) + mapa de riscos + recomendação executiva (tabela de plano de ação) + bastidores (incl. mapeamento de parcerias) |
| `readout-concept-ideation-sprint.html` | `concept-ideation-sprint` | `readout-concept-ideation-sprint.context.json` | Recomendação + concept cards + priorização 360º (matriz + ranking) + territórios de solução + bastidores (reenquadramento, divergência por lente, clustering) |
| `readout-crisis-committee.html` | `crisis-committee` | `readout-crisis-committee.context.json` | Manchete de impacto + cenário reenquadrado + matriz de impacto (1 linha por especialista × Impacto/Efeito/Recomendação, célula = lista ≤4) + mapa de impactos (grade horizonte × severidade) + recomendação estratégica + leitura transversal + bastidores + verificação independente (quando o quality-gate roda; rubrica `readout-crisis`) |

---

<!-- Para adicionar um artefato visual, consulte INGEST.md → seção VISUAL ARTIFACT. -->
