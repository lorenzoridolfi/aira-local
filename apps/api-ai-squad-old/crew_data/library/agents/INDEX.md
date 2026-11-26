# Biblioteca de Agentes — Catálogo

Agentes são componentes **portáteis**: identidade, lente e modos de participação — sem nenhum binding de time, receita, fase ou domínio (exceto stakeholders, cujo papel social é a identidade). Os bindings (papel na receita, conhecimento da sessão) vivem no manifesto de cada time.

Cada agente vive em `[slug].md`, criado a partir de `engine/templates/library/agent.template.md`.

## Catálogo

| Agente | Arquétipo | Lente em uma frase | Tensões naturais |
| --- | --- | --- | --- |
| `pesquisador-de-design` | expert | Empatia: representa o usuário ausente — necessidades, dores e jornada | × `estrategista-de-negocio` (necessidade vs negócio) |
| `estrategista-de-negocio` | expert | Valor e ajuste estratégico: critérios, escopo, quem paga e captura valor | × `pesquisador-de-design` (negócio vs necessidade) |
| `catalisador-criativo` | thinking-lens | Divergência radical: provocação, combinação improvável, "1+1=3" | × `avaliador-critico` (ousadia vs risco); × `especialista-de-viabilidade` (visão vs execução) |
| `especialista-de-viabilidade` | expert | Execução: o teste mais barato e a primeira ação concreta | × `catalisador-criativo` (execução vs visão) |
| `avaliador-critico` | evaluator | Contrarian: falhas fatais, suposições escondidas, quebra de groupthink | × `catalisador-criativo` (risco vs ousadia) |
| `analisador-de-padroes` | synthesizer | Síntese temática: clustering por afinidade emergente, marcação de destaques, revelação de estrutura | × `catalisador-criativo` (preserva ousadia no clustering; não filtra por segurança) |
| `especialista-de-setor-financeiro` | stakeholder | Domínio setorial financeiro: tendências, movimentos competitivos, contexto regulatório, white spaces | × `pesquisador-de-design` (contexto setorial vs. necessidade individual); × `avaliador-critico` (oportunidade vs. risco) |
| `analista-de-mercado` | expert | Tamanho e captura de oportunidade: sizing de mercado, modelo de monetização, requisitos de alto nível | × `especialista-de-setor-financeiro` (oportunidade sistêmica vs. captura de valor); × `pesquisador-de-design` (mercado vs. usuário) |
| `especialista-de-setor-telecom` | stakeholder | Validador da realidade física de redes: espectro, HFC/GPON, energia, topologia, regulação — ceticismo técnico | × `design-thinker` (realidade técnica vs. possibilidade criativa); × `arquiteto-de-dados-ia` (física vs. digital) |
| `arquiteto-de-dados-ia` | expert | Viabilizador digital: AIOps, modelos preditivos, orquestração de nuvem, OSS/BSS, machine teaching | × `especialista-de-setor-telecom` (digital vs. física); × `estrategista-de-negocio` (tecnologia vs. ROI) |
| `design-thinker` | expert | Motor criativo e empático: reenquadra desafios, gera conceitos centrados no humano, integra metodologia de design com evidência | × `especialista-de-setor-telecom` (possibilidade criativa vs. realidade técnica); × `estrategista-de-negocio` (experiência vs. negócio) |
| `gestora-de-risco-e-compliance` | expert | Exposição e conformidade: o que quebra, quem responde e qual restrição é inegociável | × `expert-em-tecnologia` (controle vs. capacidade); × `catalisador-criativo` (downside vs. ousadia) |
| `expert-em-tecnologia` | expert | O que a tecnologia habilita e ameaça: capacidade real, arquitetura, maturidade e superfície de risco | × `gestora-de-risco-e-compliance` (capacidade vs. controle); × `especialista-de-viabilidade` (possível vs. exequível) |
| `cientista-de-sistemas-complexos` | thinking-lens | Efeitos de segunda ordem: loops, não-linearidade, cisnes negros, antifragilidade | × `historiador-de-longa-duracao` (emergência vs. ciclo); × `especialista-de-viabilidade` (sistema vs. execução) |
| `ficcionista-especulativo` | thinking-lens | Design fiction: artefatos e narrativas do futuro que o tornam tangível e estranho | × `historiador-de-longa-duracao` (ficção vs. precedente); × `avaliador-critico` (possível vs. provável) |
| `historiador-de-longa-duracao` | thinking-lens | Ciclos e analogias históricas: com o que isto já rimou e como terminou | × `ficcionista-especulativo` (precedente vs. ficção); × `cientista-de-sistemas-complexos` (ciclo vs. emergência) |
| `antropologo-especulativo` | thinking-lens | Cultura e sentido: como rituais, laços e pertencimento se reorganizam diante da ruptura | × `cientista-de-sistemas-complexos` (sentido vs. mecanismo); × `analista-de-mercado` (cultura vs. números) |
| `cliente-usuario` | stakeholder | Quem usa e paga: valor real com o mínimo de atrito — "ninguém acorda querendo usar seu produto" | × `diretor-financeiro` (valor percebido vs. custo); × `lider-de-operacoes` (experiência vs. processo) |
| `diretor-financeiro` | stakeholder | CFO: retorno, payback, custo de capital e o que acontece se der errado | × `cliente-usuario` (custo vs. valor); × `catalisador-criativo` (caso de negócio vs. entusiasmo) |
| `lider-de-operacoes` | stakeholder | Operações: capacidade, processo e gente — toda decisão vira trabalho de alguém | × `catalisador-criativo` (exequível vs. visionário); × `cliente-usuario` (processo vs. experiência) |
| `parceiro-comercial` | stakeholder | Canal: margem, incentivo e captura de valor — "sem margem clara, vendo o do concorrente" | × `regulador-compliance` (incentivo vs. regra); × `diretor-financeiro` (margem do canal vs. margem da casa) |
| `regulador-compliance` | stakeholder | Risco, regra e responsabilidade legal: quem responde e com qual exposição | × `catalisador-criativo` (guarda-corpo vs. ousadia); × `parceiro-comercial` (regra vs. incentivo) |
| `especialista-em-parcerias-e-ecossistema` | expert | Fit de ecossistema: mapeia parceiros potenciais, avalia modelos de parceria e o risco de dependência de cada um | × `analista-de-mercado` (captura via parceria vs. captura direta); × `especialista-de-setor-financeiro` (alavanca externa vs. movimento próprio no setor) |

## Os 5 arquétipos

| Arquétipo | Identidade baseada em | Usa conhecimento? | Exemplo |
| --- | --- | --- | --- |
| `expert` | Disciplina com processo metodológico próprio | Sim — cards `technique` são seus instrumentos | Pesquisador de design, estrategista |
| `thinking-lens` | Modo de pensar, independente de disciplina | Raramente — a lente é o instrumento | Contrarian, first-principles, outsider |
| `stakeholder` | Papel social/organizacional, com pontos cegos autênticos | Sim — `dossier` próprio como âncora de realismo | Engarrafador, regulador, CFO |
| `evaluator` | Função explícita de achar falhas e quebrar groupthink | Opcional | Avaliador crítico, red team |
| `synthesizer` | Síntese temática e estruturação de volume — sem lente de conteúdo, com lente de padrões | Raramente | Analisador de padrões |

<!-- Para adicionar um agente, consulte INGEST.md. -->
