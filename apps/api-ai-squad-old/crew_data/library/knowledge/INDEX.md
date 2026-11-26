# Biblioteca de Conhecimento — Catálogo

Fonte canônica de todo o grounding do ecossistema: técnicas, frameworks, dossiês, datasets e guias de estilo. **Um item por assunto; zero duplicação** — se dois agentes usam a mesma técnica, ambos apontam para o mesmo card. Como cada kind entra na sessão: `engine/protocols/grounding-protocol.md`.

- Cards simples / rubricas: `library/knowledge/methods/[slug].md`
- Dossiês: `library/knowledge/dossiers/[slug]/`

---

## Methods

**Visual (campo `visual-artifact:` do card):** todo método de `kind: technique` declara `visual-artifact: <path> | none`; `framework` e `rubric` nunca têm visual. A lista canônica de quais métodos têm template visual vive em `methods/INDEX.md` (fonte única, consultada em runtime pelo `designer-de-entregaveis`) — não a duplique aqui. Métodos sem template declaram `none` e ganham um sob demanda quando uma receita os usar. Catálogo dos templates: `library/visual-artifacts/INDEX.md`.

| Item | Kind | Descrição | Usado por |
| --- | --- | --- | --- |
| `abstraction-laddering` | technique | Escada de abstração para reenquadrar o problema | orquestrador (innovation-crew) |
| `problem-definition` | technique | 6 perguntas que definem o problema certo | orquestrador (innovation-crew) |
| `target-group` | technique | Mapear e nomear grupos-alvo e necessidades | `pesquisador-de-design` |
| `customer-experience-map` | technique | Jornada cronológica e dores prioritárias | `pesquisador-de-design` |
| `guiding-criteria` | technique | Critérios-guia curtos e verificáveis | `estrategista-de-negocio` |
| `brainstorming` | technique | 4 regras + 6 heurísticas de geração de ideias | `catalisador-criativo` (+ todos em divergência) |
| `decision-matrix` | technique | Opções × critérios de mesmo peso (score normalizado /100) | `estrategista-de-negocio` |
| `prototype-testing-plan` | technique | Teste barato de hipótese central + primeira ação | `especialista-de-viabilidade` |
| `readout-crisis` | rubric | Critérios de qualidade do readout de comitê de crise / simulação de impactos | verificador (`independent-check`) |
| `readout-workshop` | rubric | Critérios de qualidade do readout de ideação | verificador (`independent-check`) |
| `business-model-canvas` | technique | Mapa visual de 9 blocos para avaliar relevância econômica de uma ideia e alinhar o grupo | `estrategista-de-negocio` |
| `causes-diagram` | technique | Decompõe problema em sintomas e causas subjacentes para separar causa de efeito e revelar lacunas | `avaliador-critico` |
| `fishbone-diagram` | technique | Diagrama espinha de peixe (4Ms) para mapear causas de um problema e apoiar decisões de design | `avaliador-critico` |
| `affinity-diagram` | technique | Organiza itens por afinidade em clusters temáticos para revelar macro-áreas e janelas de oportunidade | `analisador-de-padroes` |
| `iceberg-model` | technique | 4 níveis de abstração sistêmica (Eventos → Padrões → Estruturas → Modelos Mentais) para revelar causas ocultas | `analisador-de-padroes` |
| `wwwwwh` | technique | Checklist de 6 dimensões (Who/What/Where/When/Why/How) que decompõe um problema antes de formalizá-lo | `pesquisador-de-design` |
| `stakeholders-map` | technique | Lista, categoriza e prioriza stakeholders por aspecto do projeto para criar referência compartilhada | `pesquisador-de-design` |
| `actors-map` | technique | Mapeia relações entre stakeholders de um serviço — quem conecta com quem, como, onde e por quê | `pesquisador-de-design` |
| `people-connections-map` | technique | Organiza stakeholders em círculos concêntricos de proximidade ao público-alvo agrupados por setor | `pesquisador-de-design` |
| `experience-map` | technique | Documenta experiências de múltiplos stakeholders via entrevistas e compara relatos para revelar padrões | `pesquisador-de-design` |
| `swot-analysis` | technique | Diagnóstico estratégico em quatro quadrantes (S/W/O/T) com integração cruzada e recomendações SMART | `estrategista-de-negocio` |
| `market-sizing` | technique | Estimativa de tamanho de oportunidade em três camadas (TAM-SAM-SOM) ou bottom-up, com premissas explícitas | `estrategista-de-negocio` |
| `competitive-landscape` | technique | Mapeamento de movimentos competitivos, categorização de players e identificação de white spaces | `estrategista-de-negocio` |
| `regulatory-landscape` | technique | Mapeamento de restrições e habilitadores regulatórios — impacto e urgência de compliance | `estrategista-de-negocio` |
| `frame-challenge` | technique | Reenquadra o problema questionando suposições implícitas do briefing para ampliar o espaço de soluções | orquestrador (innovation-crew) |
| `fast-idea-generator` | technique | 9 desafios-tipo (inversão, integração, subtração…) aplicados a um conceito para destravar ideias surpreendentes | `catalisador-criativo` |
| `analogies-metaphors` | technique | Mapear relações de domínios distantes (Analogia) ou atribuir qualidades simbólicas ao conceito (Metáfora) para sair do repertório convencional | `catalisador-criativo` |
| `reframing` | technique | Examina um problema de múltiplos ângulos, desconstruindo suposições de múltiplos atores para gerar enquadramentos alternativos e escolher o mais fértil | `design-thinker`, `catalisador-criativo` |
| `issue-tree` | technique | Decompõe um problema em ramos hierárquicos MECE — variante problema (Por quê?) revela causas raiz; variante solução (Como?) estrutura categorias de mitigação | `avaliador-critico` |
| `how-might-we` | technique | Converte um problema ou insight em pergunta "Como Podemos" calibrada no sweet-spot — ampla o bastante para divergir, específica o bastante para dar direção | `design-thinker`, `catalisador-criativo` |
| `concept-card` | technique | Sintetiza os pontos fortes de um cluster de ideias em conceito estruturado com cinco dimensões: título, descrição, impacto, inovação e viabilidade | `design-thinker` |
| `empathy-map` | technique | Organiza o que uma pessoa vê, ouve, pensa/sente, diz/faz, dores e ganhos, para sintetizar entendimento empático a partir de uma persona ou dados de campo | `pesquisador-de-design`, `design-thinker` |
| `steep-pestel` | technique | Varre o macroambiente em seis dimensões (Social, Tecnológico, Econômico, Ambiental, Político, Legal) para identificar forças externas ao desafio | `estrategista-de-negocio`, `analista-de-mercado` |
| `futures-wheel` | technique | Mapeia consequências de primeira, segunda e terceira ordem de uma mudança, radiando em camadas conectadas | `cientista-de-sistemas-complexos`, `ficcionista-especulativo` |
| `backcasting` | technique | Parte de um futuro-alvo desejável e trabalha de trás para frente até o presente, definindo marcos e primeira ação | `estrategista-de-negocio` |
| `scenario-planning` | technique | Constrói de três a quatro futuros plausíveis cruzando duas incertezas críticas em matriz 2x2, para testar estratégia contra múltiplos futuros | `ficcionista-especulativo`, `historiador-de-longa-duracao`, `estrategista-de-negocio` |
| `risk-matrix` | technique | Pontua e prioriza riscos cruzando probabilidade × impacto, separando ação imediata de monitoramento | `gestora-de-risco-e-compliance`, `avaliador-critico` |
| `technology-impact-assessment` | technique | Avalia consequências sociais, econômicas e éticas de uma tecnologia específica sobre seus públicos afetados | `expert-em-tecnologia` |
| `tech-radar` | technique | Mapeia múltiplas tecnologias candidatas em quadrantes e anéis de maturidade de adoção (adotar/testar/avaliar/evitar) | `expert-em-tecnologia` |
| `design-fiction` | technique | Constrói protótipos diegéticos — artefatos concretos de um mundo futuro — para tornar um cenário especulativo tangível e discutível | `ficcionista-especulativo` |
| `balancing-feedback-loop` | technique | Identifica o mecanismo que resiste a uma mudança e estabiliza um sistema em torno de uma meta, via lacuna entre nível atual e desejado | `cientista-de-sistemas-complexos` |
| `reinforcing-feedback-loop` | technique | Identifica o mecanismo em que variáveis se realimentam e se amplificam, produzindo mudanças exponenciais de crescimento ou colapso | `cientista-de-sistemas-complexos` |
| `sensorial-brainstorming` | technique | Brainstorming guiado pelos cinco sentidos (visão, olfato, tato, audição, paladar) para gerar ideias fora do repertório visual/auditivo padrão | `catalisador-criativo` |

---

## Dossiers

Cada dossiê vive em `dossiers/[slug]/`. O INDEX.md é mapa de navegação (não lido por agentes); o conteúdo fica nos arquivos de slice com `audience:` declarado.

| Dossiê | Slices | Criado em |
|---|---|---|
| `setor-financeiro` | **Panorama:** `estrutura-e-regulacao.md` · `players-e-movimentos.md` · `white-spaces-e-tensoes.md` · `comportamento-pme.md` · `pme-mercado-2026.md` · `seguros-open-insurance-mercado.md` · `custo-e-risco-de-entrega-digital.md` · `letramento-financeiro-do-consumidor.md` · `sociologia-do-consumo-financeiro.md` · `comportamento-consumidor-open-finance.md` · `monetizacao-pos-consentimento.md` · `ia-generativa-banca-2026.md` · `credito-consignado-open-finance.md` · `bnpl-pix-parcelado.md` · `mei-autonomos-pejotizacao.md` · `credito-verde-financas-sustentaveis.md` · `baas-embedded-finance-provedores.md` · `cx-benchmarking-nps-prism.md` · `talento-tech-bancario-edtech-b2b.md` · `fraude-autenticacao-open-finance.md` — **STEEPL:** `tendencias-sociais-demograficas.md` · `tendencias-tecnologicas.md` · `tendencias-economicas.md` · `tendencias-ecologicas.md` · `tendencias-geopoliticas.md` · `tendencias-regulatorias.md` | 2026-06-30 (estendido 2026-07-24, 2026-08-03 e 2026-08-11) |

> Este índice ficou 12 slices atrás entre 2026-07-24 e 2026-08-11 — as deep-dive de agosto entraram no `dossiers/setor-financeiro/INDEX.md` e não aqui. Ao ingerir slice nova, os DOIS índices são obrigatórios: este registra a existência do componente, o do dossiê descreve o conteúdo.

**Pendentes de ingestão** (planejados, ainda sem arquivo em disco — não referenciar em `## Seus dossiês` até a ingestão):

- `setor-telecom` (dossiê inteiro): `infraestrutura-e-regulacao.md` · `players-e-movimentos.md` · `servitization-models.md` · `white-spaces-tensoes.md` · `comportamento-b2b.md` — plano em `_devs_revisions/inclusao_time_telecom.md`

---

## Os kinds

| Kind | O que é | Leitor típico |
| --- | --- | --- |
| `technique` | Card de técnica/ferramenta operacional | Sub-agente (instrumento de tarefa) |
| `framework` | Backbone metodológico de sessão | Orquestrador |
| `dossier` | Base factual sobre um ator/organização | Apenas o agente dono |
| `dataset` | Dados de referência citáveis | Quem a fase indicar |
| `style` | Vocabulário/tom de um domínio | Orquestrador (entregáveis) |
| `rubric` | Critérios de qualidade de um entregável | Verificador (`independent-check`) |

<!-- Para adicionar um item de conhecimento, consulte INGEST.md. -->
