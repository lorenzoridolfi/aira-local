# Mapa de habilidades — rastreio agente ↔ habilidade

<!-- GERADO por kit/lint_library.py — NÃO editar à mão. Regenere com:
     python kit/lint_library.py --write-map -->

Fonte de verdade: as tabelas `## Seus instrumentos` / `## Seus dossiês` /
`## Seus dados` de cada `library/agents/<slug>.md`. Este arquivo é o índice
invertido, para reuso seguro ao criar agentes novos (criar-agente-aira).

## Habilidade → agentes que a usam

| Habilidade (methods/) | Agentes |
| --- | --- |
| `abstraction-laddering` | — órfã — |
| `actors-map` | `arquiteto-de-dados-ia`, `especialista-de-setor-financeiro`, `especialista-de-setor-telecom`, `especialista-em-parcerias-e-ecossistema`, `pesquisador-de-design` |
| `affinity-diagram` | `analisador-de-padroes` |
| `analogies-metaphors` | `catalisador-criativo`, `ficcionista-especulativo`, `historiador-de-longa-duracao` |
| `backcasting` | `estrategista-de-negocio` |
| `balancing-feedback-loop` | `cientista-de-sistemas-complexos` |
| `brainstorming` | `analista-de-mercado`, `arquiteto-de-dados-ia`, `catalisador-criativo`, `design-thinker`, `especialista-de-setor-financeiro`, `especialista-de-setor-telecom`, `estrategista-de-negocio`, `pesquisador-de-design` |
| `business-model-canvas` | `analista-de-mercado`, `arquiteto-de-dados-ia`, `especialista-em-parcerias-e-ecossistema`, `estrategista-de-negocio` |
| `causes-diagram` | `arquiteto-de-dados-ia`, `avaliador-critico`, `cientista-de-sistemas-complexos`, `especialista-de-setor-telecom`, `gestora-de-risco-e-compliance` |
| `competitive-landscape` | `especialista-de-setor-financeiro`, `especialista-de-setor-telecom`, `expert-em-tecnologia` |
| `concept-card` | `design-thinker` |
| `customer-experience-map` | `design-thinker`, `pesquisador-de-design` |
| `decision-matrix` | `analista-de-mercado`, `especialista-em-parcerias-e-ecossistema`, `estrategista-de-negocio` |
| `design-fiction` | `ficcionista-especulativo` |
| `empathy-map` | `design-thinker`, `pesquisador-de-design` |
| `experience-map` | `antropologo-especulativo` |
| `fast-idea-generator` | `catalisador-criativo`, `ficcionista-especulativo` |
| `fishbone-diagram` | `avaliador-critico`, `cientista-de-sistemas-complexos` |
| `frame-challenge` | `catalisador-criativo`, `design-thinker` |
| `futures-wheel` | `cientista-de-sistemas-complexos`, `ficcionista-especulativo` |
| `guiding-criteria` | `analista-de-mercado`, `especialista-em-parcerias-e-ecossistema`, `estrategista-de-negocio` |
| `how-might-we` | `catalisador-criativo`, `design-thinker`, `ficcionista-especulativo` |
| `iceberg-model` | `antropologo-especulativo`, `avaliador-critico`, `cientista-de-sistemas-complexos`, `expert-em-tecnologia`, `historiador-de-longa-duracao` |
| `issue-tree` | `avaliador-critico`, `gestora-de-risco-e-compliance` |
| `market-sizing` | `analista-de-mercado` |
| `people-connections-map` | `analisador-de-padroes`, `antropologo-especulativo`, `design-thinker` |
| `problem-definition` | `design-thinker`, `pesquisador-de-design` |
| `prototype-testing-plan` | `arquiteto-de-dados-ia`, `especialista-de-viabilidade`, `estrategista-de-negocio` |
| `readout-crisis` | `gestora-de-risco-e-compliance` |
| `readout-workshop` | `especialista-de-viabilidade` |
| `reframing` | `catalisador-criativo`, `design-thinker`, `ficcionista-especulativo`, `historiador-de-longa-duracao` |
| `regulatory-landscape` | `avaliador-critico`, `especialista-de-setor-financeiro`, `especialista-de-setor-telecom`, `gestora-de-risco-e-compliance` |
| `reinforcing-feedback-loop` | `cientista-de-sistemas-complexos` |
| `risk-matrix` | `avaliador-critico`, `gestora-de-risco-e-compliance` |
| `scenario-planning` | `estrategista-de-negocio`, `ficcionista-especulativo`, `historiador-de-longa-duracao` |
| `sensorial-brainstorming` | `catalisador-criativo` |
| `stakeholders-map` | `especialista-em-parcerias-e-ecossistema`, `estrategista-de-negocio` |
| `steep-pestel` | `analista-de-mercado`, `estrategista-de-negocio` |
| `swot-analysis` | `analista-de-mercado`, `especialista-de-setor-financeiro`, `especialista-de-setor-telecom`, `estrategista-de-negocio`, `expert-em-tecnologia`, `gestora-de-risco-e-compliance` |
| `target-group` | `antropologo-especulativo`, `design-thinker`, `pesquisador-de-design` |
| `tech-radar` | `expert-em-tecnologia` |
| `technology-impact-assessment` | `expert-em-tecnologia` |
| `wwwwwh` | `design-thinker`, `pesquisador-de-design` |

## Agente → repertório declarado

| Agente | Instrumentos | Dossiês (slices) | Dados |
| --- | --- | --- | --- |
| `analisador-de-padroes` | `affinity-diagram`, `people-connections-map` | — | — |
| `analista-de-mercado` | `brainstorming`, `market-sizing`, `business-model-canvas`, `guiding-criteria`, `decision-matrix`, `swot-analysis`, `steep-pestel` | `setor-financeiro` (8 slice(s)) | — |
| `antropologo-especulativo` | `target-group`, `experience-map`, `people-connections-map`, `iceberg-model` | — | — |
| `arquiteto-de-dados-ia` | `prototype-testing-plan`, `business-model-canvas`, `causes-diagram`, `brainstorming`, `actors-map` | `setor-financeiro` (2 slice(s)) | — |
| `avaliador-critico` | `causes-diagram`, `iceberg-model`, `fishbone-diagram`, `regulatory-landscape`, `issue-tree`, `risk-matrix` | — | — |
| `catalisador-criativo` | `brainstorming`, `frame-challenge`, `fast-idea-generator`, `analogies-metaphors`, `reframing`, `how-might-we`, `sensorial-brainstorming` | — | — |
| `cientista-de-sistemas-complexos` | `iceberg-model`, `causes-diagram`, `fishbone-diagram`, `futures-wheel`, `reinforcing-feedback-loop`, `balancing-feedback-loop` | — | — |
| `cliente-usuario` | — | — | — |
| `design-thinker` | `frame-challenge`, `problem-definition`, `brainstorming`, `customer-experience-map`, `target-group`, `empathy-map`, `wwwwwh`, `people-connections-map`, `reframing`, `how-might-we`, `concept-card` | — | — |
| `diretor-financeiro` | — | — | — |
| `especialista-de-setor-financeiro` | `brainstorming`, `competitive-landscape`, `regulatory-landscape`, `actors-map`, `swot-analysis` | `setor-financeiro` (11 slice(s)) | — |
| `especialista-de-setor-telecom` | `regulatory-landscape`, `competitive-landscape`, `swot-analysis`, `causes-diagram`, `brainstorming`, `actors-map` | — | — |
| `especialista-de-viabilidade` | `prototype-testing-plan`, `readout-workshop` | `setor-financeiro` (1 slice(s)) | — |
| `especialista-em-parcerias-e-ecossistema` | `actors-map`, `stakeholders-map`, `business-model-canvas`, `guiding-criteria`, `decision-matrix` | `setor-financeiro` (6 slice(s)) | — |
| `estrategista-de-negocio` | `brainstorming`, `guiding-criteria`, `decision-matrix`, `business-model-canvas`, `stakeholders-map`, `prototype-testing-plan`, `swot-analysis`, `steep-pestel`, `scenario-planning`, `backcasting` | `setor-financeiro` (5 slice(s)) | — |
| `expert-em-tecnologia` | `competitive-landscape`, `iceberg-model`, `swot-analysis`, `technology-impact-assessment`, `tech-radar` | `setor-financeiro` (5 slice(s)) | — |
| `ficcionista-especulativo` | `analogies-metaphors`, `reframing`, `how-might-we`, `fast-idea-generator`, `futures-wheel`, `scenario-planning`, `design-fiction` | — | — |
| `gestora-de-risco-e-compliance` | `regulatory-landscape`, `swot-analysis`, `issue-tree`, `causes-diagram`, `risk-matrix`, `readout-crisis` | `setor-financeiro` (5 slice(s)) | — |
| `historiador-de-longa-duracao` | `analogies-metaphors`, `iceberg-model`, `reframing`, `scenario-planning` | — | — |
| `lider-de-operacoes` | — | — | — |
| `parceiro-comercial` | — | — | — |
| `pesquisador-de-design` | `brainstorming`, `target-group`, `customer-experience-map`, `actors-map`, `wwwwwh`, `problem-definition`, `empathy-map` | `setor-financeiro` (6 slice(s)) | — |
| `regulador-compliance` | — | — | — |
