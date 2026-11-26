// @mock — remove when real API is connected
//
// Catálogo de Squads — Innovation Crew + Comitê de Oportunidades.
//   2 times disponíveis:
//     • "Innovation Crew" (receita ideation-workshop) — Facilitador + 6 lentes
//       canônicas. Plugado no motor (innovation-crew-v3).
//     • "Comitê de Oportunidades" (receita opportunity-committee, V1.5) —
//       Facilitador + 5 lentes do setor financeiro: 2 novas (especialista de
//       setor financeiro, analista de mercado) e 3 reusadas da Inovação
//       (pesquisador, avaliador, analisador). Catálogo/mock — ainda sem
//       engine-squad no motor.
//   Roster fiel a teams/*/team.md + library/agents/* (V1.5).
//
// Notas:
//   • Cada agente carrega seu repertório de métodos (library/knowledge/methods)
//     como habilidades; ícones temáticos mapeados para lucide em ExpertCard.
//   • Ilustrações: assets/experts-aira-squad/webp/{slug}.webp + /avatars/{slug}-avatar.webp
//     (servidas via apps/web/public/assets). sexo/idade/tone preservados do
//     avatar reaproveitado.
//   • Entregável do time = readout final da receita (5 abas) + transcript +
//     visuais por fase. Sem picker de entregável (não existe na base).
import type {
  Expert,
  ExpertSkill,
  ExpertSquad,
  HubDelivery,
  HubSuggestion,
  SkillIconKey,
} from "@/features/aira-squad/types";
import type { SquadDeliverable } from "@/features/workspaces/components/attachments/types";
import { PREVIEW_SQUADS_ENABLED } from "@/lib/env";

function skill(
  id: string,
  name: string,
  icon: SkillIconKey,
  description: string,
  artifacts: string[],
  airaNative = false,
): ExpertSkill {
  return {
    id,
    name,
    icon,
    description,
    airaNative,
    files: ["Habilidade.md"],
    folders: [{ name: "Ativos", files: artifacts }],
  };
}

/* ── Inovação — Facilitador (orquestrador) + 6 agentes canônicos.
      Fiel a squad-dispatcher/squads/innovation-crew/squad.md + library/agents/*. ── */

/** Catálogo completo (live + preview). A lista que a UI consome é o
    `MOCK_EXPERTS` gated lá embaixo — este bruto existe porque as squads preview
    precisam resolver seus membros mesmo com a vitrine desligada. */
export const MOCK_EXPERTS_ALL: Expert[] = [
  {
    id: "facilitador",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-024-avatar.webp",
    name: "Facilitador",
    role: "Orquestrador da sessão",
    description:
      "Conduz o workshop de ideação. Protege a divergência da crítica prematura e a convergência da indecisão; anuncia o modo de cada fase e consolida a síntese final.",
    traits: ["Facilitação", "Neutralidade", "Síntese"],
    group: "Design",
    sexo: "Masculino",
    idade: 38,
    tone: "blue",
    skills: [
      skill("readout-ideation", "Plano de inovação", "synthesis", "Síntese, ideias, priorização, plano de ação e recomendações práticas", ["readout-ideation-workshop.html", "transcript.md"]),
      skill("readout-opportunity-committee", "Síntese executiva", "synthesis", "Oportunidades ranqueadas por impacto, viabilidade e risco regulatório, com recomendações.", ["readout-opportunity-committee.html", "transcript.md"]),
      skill("readout-crisis-committee", "Manchete e matriz de impacto", "synthesis", "Manchete de impacto + matriz por especialista (impacto, efeito, recomendação), preservando a autoria de cada lente.", ["readout-crisis-committee.html", "transcript.md"]),
      skill("readout-concept-ideation-sprint", "Concept cards priorizados", "synthesis", "Conceitos detalhados com territórios de solução, matriz de priorização 360º e recomendação com próximos passos.", ["readout-concept-ideation-sprint.html", "transcript.md"]),
      skill("facilitacao-sessao", "Facilitação da sessão", "facilitation", "Conduz a ideação por fases (CPS): enquadrar, divergir, clusterizar, criticar às cegas, decidir e planejar o teste.", ["facilitacao-sessao.md"]),
    ],
  },
  {
    id: "pesquisador-de-design",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-024-avatar.webp",
    name: "Pesquisador de Design",
    role: "Representa o usuário ausente",
    description:
      "Lente de empatia: necessidades, dores e jornada de quem não está na sala. Ignora de propósito viabilidade e modelo de negócio — sua pergunta é “isso serve a alguém real? quem? como você sabe?”.",
    traits: ["Empatia", "Jornada", "Dores reais"],
    group: "Pesquisa",
    sexo: "Feminino",
    idade: 32,
    tone: "violet",
    recipeRole: "researcher",
    archetype: "expert",
    skills: [
      skill("target-group", "Grupos-alvo", "empathy", "Nomear e dimensionar grupos-alvo com necessidades específicas.", ["target-group.md"]),
      skill("customer-experience-map", "Mapa da jornada", "observation", "Mapear a jornada atual e priorizar as dores por intensidade observada.", ["customer-experience-map.md"]),
      skill("actors-map", "Mapa de atores", "stakeholders", "Mapear o ecossistema de atores quando a rede de relações importa tanto quanto o usuário central.", ["actors-map.md"]),
      skill("wwwwwh", "5W1H de campo", "interview", "Estruturar observações de campo (quem / o quê / onde / quando / por quê / como).", ["wwwwwh.md"]),
      skill("problem-definition", "Definição do problema", "hmw", "Formular o problem statement a partir da síntese dos achados.", ["problem-definition.md", "problem-definition.html"]),
    ],
  },
  {
    id: "estrategista-de-negocio",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-020-avatar.webp",
    name: "Estrategista de Negócio",
    role: "Critérios, escopo e captura de valor",
    description:
      "Lente de ajuste estratégico: por que ESTA organização deveria fazer ISTO? Critérios explícitos antes de opiniões, fronteiras do projeto, custo de oportunidade, quem paga e quem captura valor. Ignora o encanto da ideia em si.",
    traits: ["Critérios", "Escopo", "Valor"],
    group: "Estratégia",
    sexo: "Feminino",
    idade: 41,
    tone: "amber",
    recipeRole: "strategist",
    archetype: "expert",
    skills: [
      skill("guiding-criteria", "Critérios-guia", "checklist", "Formular critérios curtos e verificáveis que pautam a decisão.", ["guiding-criteria.md"]),
      skill("decision-matrix", "Matriz de decisão", "scoring", "Montar e pontuar a decisão estruturada com critérios ponderados.", ["decision-matrix.md", "decision-matrix.html"]),
      skill("business-model-canvas", "Modelo de negócio", "market", "Avaliar como o conceito cria, entrega e captura valor.", ["business-model-canvas.md"]),
      skill("stakeholders-map", "Mapa de stakeholders", "stakeholders", "Mapear atores com poder e interesse quando o alinhamento político é central.", ["stakeholders-map.md"]),
      skill("prototype-testing-plan", "Plano de ação", "prototype", "Aterrissar a decisão em próximos passos: responsáveis, recursos e risco de adoção.", ["prototype-testing-plan.md", "prototype-testing-plan.html"]),
    ],
  },
  {
    id: "catalisador-criativo",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-004-avatar.webp",
    name: "Catalisador Criativo",
    role: "Divergência radical, “1+1=3”",
    description:
      "Lente de divergência: volume, ousadia e combinação. Quebra suposições do enunciado, combina ideias na mesa e usa o exagero como instrumento. Ignora de propósito viabilidade, custo, risco e prazo — nunca poda.",
    traits: ["Provocação", "Associação", "Ousadia"],
    group: "Design",
    sexo: "Masculino",
    idade: 33,
    tone: "blue",
    recipeRole: "provocateur",
    archetype: "thinking-lens",
    skills: [
      skill("brainstorming", "Brainstorming", "brainstorm", "Geração de volume: as 4 regras e as 6 heurísticas criativas para destravar a sala.", ["brainstorming.md", "brainstorming.html"]),
      skill("creative-problem-solving", "Creative problem solving", "ideation", "Condução por estágios do CPS (clarify → ideate → develop).", ["creative-problem-solving.md"]),
      skill("frame-challenge", "Reenquadrar o desafio", "reframe", "Atacar as suposições do enunciado antes de gerar soluções.", ["frame-challenge.md"]),
    ],
  },
  {
    id: "especialista-de-viabilidade",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-018-avatar.webp",
    name: "Especialista de Viabilidade",
    role: "O teste mais barato e a primeira ação",
    description:
      "Lente de execução: o que fazemos segunda de manhã e quanto custa descobrir se funciona? Isola a hipótese central, desenha o teste mais barato e aterrissa na primeira ação concreta. Ignora teoria e estratégia de longo prazo.",
    traits: ["Prototipagem", "Hipótese central", "Primeiro passo"],
    group: "Execução",
    sexo: "Masculino",
    idade: 45,
    tone: "teal",
    recipeRole: "executor",
    archetype: "expert",
    skills: [
      skill("prototype-testing-plan", "Plano de teste", "prototype", "Estruturar o teste do conceito: hipótese central, formato mais barato, com quem, o que medir e critério de sucesso.", ["prototype-testing-plan.md", "prototype-testing-plan.html"]),
      skill("co-creation-workshop", "Workshop de co-criação", "session", "Planejar o envolvimento de usuários ou stakeholders no teste/validação.", ["co-creation-workshop.md"]),
      skill("readout-workshop", "Readout de teste", "synthesis", "Estruturar a apresentação de resultados de um teste para comunicar achados.", ["readout-workshop.md"]),
    ],
  },
  {
    id: "avaliador-critico",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-004-avatar.webp",
    name: "Avaliador Crítico",
    role: "Falhas fatais e pontos cegos",
    description:
      "Lente contrarian: procura o que está errado, o que falta e o que vai falhar. Explicita suposições, aponta a mais frágil e descreve o modo de falha concreto — com a mitigação possível. Ignora de propósito o upside e o entusiasmo.",
    traits: ["Anti-groupthink", "Suposições", "Modo de falha"],
    group: "Estratégia",
    sexo: "Feminino",
    idade: 35,
    tone: "indigo",
    recipeRole: "critic",
    archetype: "evaluator",
    skills: [
      skill("causes-diagram", "Diagrama de causas", "analysis", "Mapear causas raiz e a cadeia causal quando a tarefa pede diagnóstico de por que algo falha.", ["causes-diagram.md"]),
      skill("iceberg-model", "Modelo iceberg", "systems", "Revelar padrões e estruturas abaixo da superfície quando suposições ocultas são a raiz.", ["iceberg-model.md"]),
      skill("fishbone-diagram", "Espinha de peixe", "risk", "Organizar categorias de causa quando o modo de falha é multidimensional.", ["fishbone-diagram.md"]),
    ],
  },
  {
    id: "analisador-de-padroes",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-001-avatar.webp",
    name: "Analisador de Padrões",
    role: "Clusters e síntese navegável",
    description:
      "Lente de síntese temática: agrupa o volume bruto por afinidade emergente (5–8 clusters), nomeia pelo conteúdo, marca destaques por ousadia e preserva tudo com autoria. Ignora avaliação de mérito, critérios de negócio e viabilidade.",
    traits: ["Clustering", "Padrões", "Preservação"],
    group: "Pesquisa",
    sexo: "Feminino",
    idade: 28,
    tone: "rose",
    recipeRole: "synthesizer",
    archetype: "synthesizer",
    skills: [
      skill("abstraction-laddering", "Escada de abstração", "patterns", "Subir e descer o nível de abstração para nomear clusters com precisão.", ["abstraction-laddering.md"]),
      skill("people-connections-map", "Mapa de conexões", "interdependence", "Quando o material bruto revela padrões de relação entre atores, não só ideias.", ["people-connections-map.md"]),
    ],
  },
  /* ── Comitê de Oportunidades — 2 lentes novas do setor financeiro (V1.5). ── */
  {
    id: "especialista-de-setor-financeiro",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-016-avatar.webp",
    name: "Especialista de Setor Financeiro",
    role: "Contexto setorial: regulação, competição e white spaces",
    description:
      "Lente setorial do mercado financeiro brasileiro: tendências com tração, movimentos competitivos e o contexto regulatório (BCB, PIX, Open Finance) que abre ou fecha cada janela. Ancora tudo em evidência do dossiê e declara premissas quando faltam dados. Ignora de propósito o entusiasmo tecnológico sem ancoragem no funcionamento real do setor.",
    traits: ["Regulação", "Movimentos competitivos", "White spaces"],
    // Base de conhecimento vinculada (biblioteca /canvas/squads/knowledge).
    knowledgeIds: ["k-res-conjunta-of", "k-guia-drex"],
    kind: "stakeholder",
    archetype: "stakeholder",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 48,
    tone: "amber",
    skills: [
      skill("competitive-landscape", "Cenário competitivo", "competitive", "Mapear players, movimentos recentes e white spaces no espaço competitivo relevante.", ["competitive-landscape.md"]),
      skill("regulatory-landscape", "Cenário regulatório", "compliance", "Mapear restrições, obrigações e habilitadores regulatórios que afetam o desafio.", ["regulatory-landscape.md"]),
      skill("actors-map", "Mapa de atores", "stakeholders", "Mapear o ecossistema de atores quando a rede de relações e incentivos é central para a oportunidade.", ["actors-map.md"]),
      skill("swot-analysis", "Análise SWOT", "analysis", "Diagnosticar a posição de um entrante ou iniciativa no contexto setorial.", ["swot-analysis.md", "swot-analysis.html"]),
    ],
  },
  {
    id: "analista-de-mercado",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-002-avatar.webp",
    name: "Analista de Mercado",
    role: "Tamanho e captura de oportunidade",
    description:
      "Lente de dimensionamento e captura: quantos clientes, quanto pagam e qual fatia é realista capturar. Estima o mercado (TAM-SAM-SOM ou bottom-up) com premissas explícitas, avalia o modelo de monetização e mapeia os requisitos que pesam no custo de entrega. Ignora a beleza da solução sem um modelo de captura defensável.",
    traits: ["Sizing de mercado", "Monetização", "Premissas explícitas"],
    // Base de conhecimento vinculada (biblioteca /canvas/squads/knowledge).
    knowledgeIds: ["k-panorama-pix"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 36,
    tone: "teal",
    archetype: "expert",
    skills: [
      skill("market-sizing", "Sizing de mercado", "market", "Estimar o tamanho de oportunidade (TAM-SAM-SOM ou bottom-up) com premissas explícitas.", ["market-sizing.md", "market-sizing.html"]),
      skill("business-model-canvas", "Modelo de negócio", "finance", "Estruturar como o conceito cria, entrega e captura valor.", ["business-model-canvas.md"]),
      skill("guiding-criteria", "Critérios de atratividade", "checklist", "Formular critérios de atratividade de mercado para uma priorização estruturada.", ["guiding-criteria.md"]),
      skill("decision-matrix", "Matriz de priorização", "scoring", "Montar e pontuar a priorização de oportunidades com critérios ponderados.", ["decision-matrix.md", "decision-matrix.html"]),
      skill("swot-analysis", "Análise SWOT", "analysis", "Diagnosticar forças, fraquezas, oportunidades e ameaças de uma iniciativa.", ["swot-analysis.md", "swot-analysis.html"]),
    ],
  },
  /* ── Comitê de Oportunidades — 6ª lente, adicionada à mesa do motor na V1.8. ── */
  {
    id: "especialista-em-parcerias-e-ecossistema",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-020-avatar.webp",
    name: "Especialista em Parcerias & Ecossistema",
    role: "Fit de ecossistema, modelo de parceria e risco de dependência",
    description:
      "Lente de parceria: pergunta se a oportunidade exige ou se beneficia de um parceiro externo e qual modelo captura valor para os dois lados. Mapeia parceiros potenciais por categoria (fintech, big tech, varejo, habilitador), testa o fit do arranjo — monetização de API, co-criação, joint venture, embedded finance — e declara o risco de depender de cada um. Ignora de propósito a beleza técnica do que se constrói sozinho quando um parceiro já opera aquela capacidade em escala.",
    traits: ["Fit de ecossistema", "Modelos de parceria", "Risco de dependência"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 41,
    tone: "violet",
    archetype: "expert",
    skills: [
      skill("actors-map", "Mapa de atores do ecossistema", "stakeholders", "Mapear quem se conecta com quem no setor — a base para identificar parceiros potenciais e o canal de relação mais provável.", ["actors-map.md"]),
      skill("stakeholders-map", "Mapa de parceiros potenciais", "stakeholders", "Catalogar e priorizar parceiros potenciais por categoria quando a comparação precisa ser estruturada.", ["stakeholders-map.md"]),
      skill("business-model-canvas", "Fit do modelo de parceria", "market", "Testar parcerias-chave e fluxo de receita do arranjo: monetização de API, co-criação, joint venture ou embedded finance.", ["business-model-canvas.md"]),
      skill("guiding-criteria", "Critérios de dependência", "checklist", "Formular o critério de dependência ou benefício de parceria para uma priorização estruturada.", ["guiding-criteria.md"]),
      skill("decision-matrix", "Matriz de priorização", "scoring", "Pontuar a dimensão de parceria na priorização de oportunidades com critérios de mesmo peso.", ["decision-matrix.md", "decision-matrix.html"]),
    ],
  },
  /* ── Roster da vitrine Febraban Tech (V1.8) — experts/stakeholders mock de
        marcação para os squads preview (docs/research/). Sem receita no motor.
        Todos têm avatarUrl próprio (ilustrações do catálogo) — o fallback
        DiceBear só cobre nomes fora do catálogo. Reutilizados entre squads. ── */
  {
    id: "especialista-de-governanca-de-portfolio",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-015-avatar.webp",
    name: "Especialista de Governança de Portfólio de Inovação",
    role: "Prioriza e governa o portfólio de inovação pelos 4 pilares (ABGi)",
    description:
      "Lente de carteira: raciocina em portfólio, não em iniciativa isolada. Rankeia as apostas de IA pelos 4 pilares (ABGi) com pesos e gates, decide o que escala, o que morre e o que espera, e amarra cada aposta a um gate de captura de valor. Ignora o encanto da iniciativa isolada sem tese de valor.",
    traits: ["Carteira", "Gates de valor", "Go/kill/hold"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 44,
    tone: "indigo",
    skills: [
      skill("decision-matrix", "Priorização de portfólio", "scoring", "Rankear iniciativas pelos 4 pilares ABGi com pesos e gates go/kill/hold.", ["decision-matrix.md", "decision-matrix.html"]),
      skill("guiding-criteria", "Critérios de governança", "checklist", "Definir os critérios e gates de valor que decidem o que escala.", ["guiding-criteria.md"]),
    ],
  },
  {
    id: "especialista-de-estrategia-de-ia",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-012-avatar.webp",
    name: "Especialista de Estratégia de IA",
    role: "Estratégia formal de GenAI: capacidades, horizontes e build-vs-buy",
    description:
      "Lente de estratégia de IA: pensa em horizontes (H1/H2/H3), separa capacidade real de moda tecnológica e liga cada aposta à captura de valor. Mapeia a maturidade das capacidades do banco e a decisão build-vs-buy. Ignora o piloto que não vira estratégia.",
    traits: ["Horizontes", "Capacidades", "Build-vs-buy"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 41,
    tone: "violet",
    skills: [
      skill("tech-radar", "Radar de capacidades", "tech", "Mapear maturidade e horizontes das capacidades de IA do banco.", ["tech-radar.md", "tech-radar.html"]),
      skill("technology-impact-assessment", "Avaliação de impacto tecnológico", "tech", "Estimar impacto e viabilidade de cada aposta de IA.", ["technology-impact-assessment.md", "technology-impact-assessment.html"]),
    ],
  },
  {
    id: "arquiteto-de-dados-e-plataforma-de-ia",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-002-avatar.webp",
    name: "Arquiteto de Dados e Plataforma de IA",
    role: "Governança de dados, plataforma, MLOps e legado que sustentam a IA",
    description:
      "Lente de plataforma: enxerga o dado e o legado por baixo da promessa de IA. Pragmático sobre nuvem, MLOps e dívida técnica invisível, expõe os requisitos que sustentam (ou travam) a IA em produção. Ignora a demo que ignora onde o dado mora.",
    traits: ["Dados", "Legado", "MLOps"],
    kind: "expert",
    group: "Execução",
    sexo: "Masculino",
    idade: 38,
    tone: "teal",
    skills: [
      skill("iceberg-model", "Diagnóstico de plataforma e legado", "systems", "Expor as camadas de dado e legado que travam a IA.", ["iceberg-model.md", "iceberg-model.html"]),
      skill("technology-impact-assessment", "Avaliação de impacto de plataforma", "tech", "Avaliar requisitos de dados, MLOps e nuvem para escalar IA.", ["technology-impact-assessment.md", "technology-impact-assessment.html"]),
    ],
  },
  {
    id: "especialista-de-gestao-de-mudanca",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-014-avatar.webp",
    name: "Especialista de Gestão de Mudança",
    role: "Adoção, capacitação e transição da equipe na virada para IA",
    description:
      "Lente de adoção: o valor da IA trava nas pessoas, não no modelo. Antecipa resistência, desenha capacitação e planeja a transição da equipe, não só a implantação. Ignora o roadmap técnico que esquece quem opera.",
    traits: ["Adoção", "Capacitação", "Transição"],
    kind: "expert",
    group: "Execução",
    sexo: "Feminino",
    idade: 46,
    tone: "amber",
    skills: [
      skill("actors-map", "Mapa de atores da mudança", "stakeholders", "Identificar quem adota, quem resiste e quem patrocina.", ["actors-map.md"]),
      skill("people-connections-map", "Rede de influência e adoção", "interdependence", "Desenhar as conexões que aceleram a adoção.", ["people-connections-map.md"]),
    ],
  },
  {
    id: "patrocinador-executivo-de-inovacao",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-027-avatar.webp",
    name: "Patrocinador Executivo de Inovação",
    role: "Aprova budget e cobra captura de valor do portfólio de IA",
    description:
      "Parte interessada C-level que aprova o budget e cobra captura de valor. Pensa em ROI, dono e KPI; impaciente com PoC sem tese. Consultado para validar a aposta, não para executá-la.",
    traits: ["Budget", "ROI", "Cobra dono"],
    kind: "stakeholder",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 52,
    tone: "blue",
    skills: [
      skill("guiding-criteria", "Critérios de aprovação de budget", "checklist", "Definir o que uma iniciativa precisa provar para liberar investimento.", ["guiding-criteria.md"]),
      skill("decision-matrix", "Decisão de alocação", "scoring", "Aprovar ou vetar a alocação por captura de valor.", ["decision-matrix.md", "decision-matrix.html"]),
    ],
  },
  {
    id: "especialista-de-confiabilidade-e-validacao-cruzada",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-010-avatar.webp",
    name: "Especialista de Confiabilidade e Validação Cruzada",
    role: "Checagem cruzada entre agentes e atestado de confiabilidade",
    description:
      "Lente de confiabilidade: confronta a saída dos outros agentes, mede a consistência antes de confiar e caça a alucinação silenciosa. Converte confiança em atestado auditável — o guardian agent que materializa a validação cruzada. Ignora a resposta convincente que ninguém checou.",
    traits: ["Validação cruzada", "Consistência", "Atestado"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 39,
    tone: "violet",
    skills: [
      skill("frame-challenge", "Validação cruzada entre agentes", "reframe", "Confrontar as saídas de agentes e medir a consistência da decisão.", ["frame-challenge.md"]),
      skill("issue-tree", "Árvore de verificação", "analysis", "Decompor a saída em pontos verificáveis para atestar confiança.", ["issue-tree.md", "issue-tree.html"]),
    ],
  },
  {
    id: "especialista-de-governanca-e-etica-de-ia",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-016-avatar.webp",
    name: "Especialista de Governança e Ética de IA",
    role: "Viés, alucinação, model risk e compliance de IA",
    description:
      "Lente de risco de modelo: ataca viés, alucinação e fairness com método, distingue risco de modelo de risco de dado e conhece a supervisão de modelos (Res. BCB, MED 2.0). Ignora a adoção de IA que pula a supervisão.",
    traits: ["Viés", "Model risk", "Supervisão"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 43,
    tone: "indigo",
    skills: [
      skill("technology-impact-assessment", "Avaliação de risco de modelo", "tech", "Medir viés, alucinação e exposição regulatória do modelo.", ["technology-impact-assessment.md", "technology-impact-assessment.html"]),
      skill("risk-matrix", "Matriz de risco de IA", "risk", "Priorizar riscos de modelo, dado e conformidade.", ["risk-matrix.md", "risk-matrix.html"]),
    ],
  },
  {
    id: "encarregado-de-compliance-e-riscos",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-009-avatar.webp",
    name: "Encarregado de Compliance e Riscos",
    role: "Aceita o parecer, presta contas ao BCB e assina o risco",
    description:
      "Parte interessada que aceita o parecer, presta contas ao BCB e assina o risco. Pensa em apetite de risco e trilha de auditoria; valida e assina, não executa. Consultado para aceitar o atestado.",
    traits: ["Apetite de risco", "Trilha de auditoria", "Assina"],
    kind: "stakeholder",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 49,
    tone: "blue",
    skills: [
      skill("stakeholders-map", "Mapa de partes e prestação de contas", "stakeholders", "Mapear quem responde ao BCB e assina o risco.", ["stakeholders-map.md"]),
      skill("guiding-criteria", "Critérios de aceite do parecer", "checklist", "Definir o que precisa constar para aceitar o atestado.", ["guiding-criteria.md"]),
    ],
  },
  {
    id: "especialista-de-prevencao-a-fraudes",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-014-avatar.webp",
    name: "Especialista de Prevenção a Fraudes",
    role: "Tipologias de golpe, controles e trade-off risco x fricção",
    description:
      "Lente antifraude: domina tipologias de golpe (engenharia social, contas laranja, estorno), a régua MED e o desenho de controles com o menor atrito para o cliente legítimo. Calibra risco contra fricção. Ignora o controle que blinda o banco e pune o cliente honesto.",
    traits: ["Tipologias de golpe", "Controles", "Risco x fricção"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 40,
    tone: "rose",
    skills: [
      skill("fishbone-diagram", "Tipologias de golpe", "risk", "Mapear vetores de fraude e a raiz de cada tipologia.", ["fishbone-diagram.md"]),
      skill("risk-matrix", "Matriz de contramedidas", "risk", "Rankear controles por risco x esforço.", ["risk-matrix.md", "risk-matrix.html"]),
    ],
  },
  {
    id: "especialista-de-threat-intelligence",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-017-avatar.webp",
    name: "Especialista de Threat Intelligence",
    role: "Mentalidade de atacante e antecipação de vetores emergentes",
    description:
      "Lente do adversário: pensa como o atacante para antecipar vetores emergentes (deepfakes, engenharia social) e diverge os cenários de ataque antes que aconteçam. Ignora a defesa que só olha para o golpe de ontem.",
    traits: ["Mentalidade de atacante", "Vetores emergentes", "Red team"],
    kind: "expert",
    group: "Design",
    sexo: "Masculino",
    idade: 35,
    tone: "rose",
    skills: [
      skill("scenario-planning", "Cenários de ataque", "scenarios", "Antecipar vetores emergentes pensando como o adversário.", ["scenario-planning.md", "scenario-planning.html"]),
      skill("futures-wheel", "Roda de consequências", "vision", "Projetar desdobramentos de um novo vetor de ataque.", ["futures-wheel.md", "futures-wheel.html"]),
    ],
  },
  {
    id: "especialista-de-credito-inclusivo",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-012-avatar.webp",
    name: "Especialista de Crédito Inclusivo",
    role: "Crédito para thin-file e desbancarizados com dados alternativos",
    description:
      "Lente de inclusão: traduz conta de luz e fluxo PIX em capacidade de pagamento, pensa microcrédito e limites progressivos, e é obcecada por não replicar a exclusão dentro do algoritmo. Ignora o score que só sabe olhar para quem já tem histórico.",
    traits: ["Dados alternativos", "Thin-file", "Microcrédito"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 37,
    tone: "teal",
    skills: [
      skill("abstraction-laddering", "Lógica de scoring thin-file", "patterns", "Traduzir dado alternativo em capacidade de pagamento.", ["abstraction-laddering.md"]),
      skill("concept-card", "Concept card do produto", "concept", "Desenhar o produto de crédito inclusivo testável.", ["concept-card.md", "concept-card.html"]),
    ],
  },
  {
    id: "consumidor-desbancarizado",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-005-avatar.webp",
    name: "Consumidor Desbancarizado",
    role: "Brasileiro sem cartão e sem histórico, que contesta o time na sala",
    description:
      "Parte interessada central da inclusão: brasileiro de renda informal e variável, sem cartão e sem histórico, que desconfia de letra miúda e precisa de crédito para emergência, não consumo. Contesta na sala, em tempo real, a solução pensada para ele.",
    traits: ["Renda informal", "Desconfia de tarifa", "Voz vivida"],
    kind: "stakeholder",
    group: "Pesquisa",
    sexo: "Masculino",
    idade: 33,
    tone: "amber",
    skills: [
      skill("empathy-map", "Voz vivida do desbancarizado", "empathy", "Contradizer em tempo real as suposições que o time faz sobre ele.", ["empathy-map.md", "empathy-map.html"]),
    ],
  },
  {
    id: "especialista-em-regulacao-do-bcb",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-019-avatar.webp",
    name: "Especialista em Regulação do BCB",
    role: "Traduz a agenda normativa do BCB em impacto, prazo e obrigação",
    description:
      "Lente de compliance viva: domina os normativos e o calendário do BCB, separa o que já é regra do que ainda é consulta e converte norma em roadmap acionável (PIX 2.0, fases do Open Finance, Drex). Ignora a leitura regulatória que chega depois do edital.",
    traits: ["Normativos", "Calendário do BCB", "Norma em roadmap"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 47,
    tone: "blue",
    skills: [
      skill("regulatory-landscape", "Radar regulatório", "compliance", "Traduzir normativos e consultas do BCB em prazos e obrigações.", ["regulatory-landscape.md"]),
      skill("scenario-planning", "Cenários regulatórios", "scenarios", "Projetar trajetórias de PIX 2.0, Open Finance e Drex.", ["scenario-planning.md", "scenario-planning.html"]),
    ],
  },
  {
    id: "regulador-do-bcb",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-028-avatar.webp",
    name: "Regulador do BCB",
    role: "A visão do supervisor sobre o que será exigido e fiscalizado",
    description:
      "Parte interessada a consultar: a visão do supervisor. Pensa em risco sistêmico e proteção do consumidor, cobra evidência de conformidade (não intenção) e sinaliza a direção da próxima norma. Dá o contraditório de quem escreve e fiscaliza a regra.",
    traits: ["Risco sistêmico", "Proteção do consumidor", "Contraditório"],
    kind: "stakeholder",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 55,
    tone: "indigo",
    skills: [
      skill("stakeholders-map", "Contraditório do supervisor", "stakeholders", "Cobrar evidência de conformidade sob a lógica de risco sistêmico.", ["stakeholders-map.md"]),
    ],
  },
  {
    id: "especialista-de-personalizacao-em-escala",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-017-avatar.webp",
    name: "Especialista de Personalização em Escala",
    role: "Traduz segmentos e sinais em experiências individualizadas",
    description:
      "Lente de personalização em escala: traduz micro-segmentos, propensão e sinais em experiências individualizadas, orquestrando next-best-action sem estourar a operação. Transforma 'um banco para cada cliente' de slogan em desenho executável. Ignora a personalização que não escala.",
    traits: ["Micro-segmentação", "Next-best-action", "Escala"],
    kind: "expert",
    group: "Design",
    sexo: "Feminino",
    idade: 36,
    tone: "violet",
    skills: [
      skill("people-connections-map", "Orquestração de next-best-action", "interdependence", "Traduzir sinais em experiências individualizadas em escala.", ["people-connections-map.md"]),
      skill("customer-experience-map", "Jornada personalizada", "observation", "Desenhar o momento-alvo de personalização por segmento.", ["customer-experience-map.md"]),
    ],
  },
  {
    id: "encarregado-de-protecao-de-dados",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-008-avatar.webp",
    name: "Encarregado de Proteção de Dados",
    role: "Consentimento, finalidade e o limite ético da personalização",
    description:
      "Parte interessada que defende o titular: consentimento, finalidade e minimização do dado. Marca onde a personalização e a rastreabilidade cruzam a linha do creepy e exige base legal para cada uso. Contesta o time em nome de quem é dono do dado.",
    traits: ["Consentimento", "Linha do creepy", "Base legal"],
    kind: "stakeholder",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 42,
    tone: "teal",
    skills: [
      skill("risk-matrix", "Linha do creepy e base legal", "risk", "Marcar onde personalização e rastreabilidade violam a LGPD.", ["risk-matrix.md", "risk-matrix.html"]),
      skill("stakeholders-map", "Mapa de titulares e consentimento", "stakeholders", "Defender minimização e finalidade do dado do titular.", ["stakeholders-map.md"]),
    ],
  },
  {
    id: "especialista-de-excelencia-operacional",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-013-avatar.webp",
    name: "Especialista de Excelência Operacional",
    role: "Mapeia o fluxo de back-office e caça desperdício e gargalos",
    description:
      "Lente de processo: enxerga o fluxo de back-office ponta a ponta e caça desperdício, retrabalho e gargalo. Lean e cético com o 'sempre foi assim'. Ignora a automação de uma etapa que deveria simplesmente deixar de existir.",
    traits: ["Lean", "Fluxo ponta a ponta", "Desperdício"],
    kind: "expert",
    group: "Execução",
    sexo: "Masculino",
    idade: 45,
    tone: "amber",
    skills: [
      skill("issue-tree", "Árvore de desperdício", "analysis", "Decompor o processo e localizar gargalo e retrabalho.", ["issue-tree.md", "issue-tree.html"]),
      skill("causes-diagram", "Diagrama de causas", "analysis", "Rastrear a raiz do retrabalho no fluxo.", ["causes-diagram.md"]),
    ],
  },
  {
    id: "especialista-de-automacao-inteligente",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-009-avatar.webp",
    name: "Especialista de Automação Inteligente",
    role: "Avalia automatibilidade e traduz em desenho técnico (RPA, agentes)",
    description:
      "Lente de viabilidade técnica: avalia o quão automatizável é cada etapa e traduz a oportunidade em desenho (RPA, agentes, GenAI), separando hype de limite real. Pensa arquitetura reutilizável. Ignora a promessa de automação que não fecha tecnicamente.",
    traits: ["RPA e agentes", "Viabilidade técnica", "Reuso"],
    kind: "expert",
    group: "Execução",
    sexo: "Feminino",
    idade: 34,
    tone: "teal",
    skills: [
      skill("tech-radar", "Radar de automação", "tech", "Separar hype de viabilidade técnica de RPA, agentes e GenAI.", ["tech-radar.md", "tech-radar.html"]),
      skill("technology-impact-assessment", "Avaliação de automatibilidade", "tech", "Medir o quão automatizável é cada etapa do processo.", ["technology-impact-assessment.md", "technology-impact-assessment.html"]),
    ],
  },
  {
    id: "analista-de-custos-e-roi",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-031-avatar.webp",
    name: "Analista de Custos e ROI",
    role: "Dimensiona economia, custo de implantação e payback",
    description:
      "Lente de retorno: dimensiona economia, custo de implantação e payback de cada automação, com premissas conservadoras e na língua do CFO. Ignora o entusiasmo sem número que sustente a decisão.",
    traits: ["Payback", "Premissas conservadoras", "Língua do CFO"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 48,
    tone: "blue",
    skills: [
      skill("market-sizing", "Dimensionamento de economia", "market", "Quantificar economia interna e payback de cada automação.", ["market-sizing.md", "market-sizing.html"]),
      skill("decision-matrix", "Matriz ROI x esforço", "scoring", "Priorizar por valor real na língua do CFO.", ["decision-matrix.md", "decision-matrix.html"]),
    ],
  },
  {
    id: "lider-de-operacoes-de-back-office",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-022-avatar.webp",
    name: "Líder de Operações de Back-office",
    role: "Dono do processo e da equipe impactada",
    description:
      "Parte interessada dona do processo e da equipe impactada. Conhece a exceção que quebra o fluxo e protege a continuidade da operação. Traz as exceções reais e o impacto humano que os experts não veem de fora.",
    traits: ["Dono do processo", "Exceção operacional", "Continuidade"],
    kind: "stakeholder",
    group: "Execução",
    sexo: "Feminino",
    idade: 50,
    tone: "amber",
    skills: [
      skill("empathy-map", "Voz da exceção operacional", "empathy", "Trazer as exceções reais e o impacto na equipe que os experts não veem de fora.", ["empathy-map.md", "empathy-map.html"]),
    ],
  },
  {
    id: "especialista-de-financas-sustentaveis",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-013-avatar.webp",
    name: "Especialista de Finanças Sustentáveis",
    role: "Taxonomia verde, títulos temáticos e mensuração de impacto",
    description:
      "Lente ESG com lastro: traduz meta climática em estrutura financeira (taxonomia verde, títulos temáticos, crédito de carbono, mensuração de impacto) e é alérgica a greenwashing. Liga impacto a captura de valor. Ignora o ESG de marketing sem estrutura por trás.",
    traits: ["Taxonomia verde", "Impacto", "Anti-greenwashing"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 40,
    tone: "teal",
    skills: [
      skill("business-model-canvas", "Tese ESG e taxonomia verde", "market", "Traduzir meta climática em estrutura financeira sem greenwashing.", ["business-model-canvas.md"]),
      skill("steep-pestel", "Leitura de forças ESG", "context", "Ler taxonomia, disclosure e pressão de mercado.", ["steep-pestel.md", "steep-pestel.html"]),
    ],
  },
  {
    id: "especialista-de-risco-climatico",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-015-avatar.webp",
    name: "Especialista de Risco Climático",
    role: "Cenários climáticos, stress test e impacto no balanço",
    description:
      "Lente de risco climático: pensa em cenários e horizontes longos, quantifica risco físico e de transição e o impacto no balanço. Contesta o otimismo verde com dados. Ignora o produto sustentável que não passa no crivo de risco.",
    traits: ["Risco físico e de transição", "Cenários", "Stress test"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 44,
    tone: "indigo",
    skills: [
      skill("scenario-planning", "Cenários climáticos", "scenarios", "Estressar risco físico e de transição no balanço.", ["scenario-planning.md", "scenario-planning.html"]),
      skill("risk-matrix", "Matriz de risco climático", "risk", "Priorizar a exposição climática por severidade.", ["risk-matrix.md", "risk-matrix.html"]),
    ],
  },
  {
    id: "especialista-de-ciberseguranca-e-resiliencia",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-010-avatar.webp",
    name: "Especialista de Cibersegurança e Resiliência",
    role: "Postura cibernética, resposta a incidentes e continuidade",
    description:
      "Lente de CISO: postura cibernética, superfície de ataque, resposta a incidentes e continuidade sob ataque. Prioriza o portfólio de defesa por exposição e custo. Ignora a defesa que protege o ativo errado primeiro.",
    traits: ["Postura de CISO", "Superfície de ataque", "Continuidade"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 42,
    tone: "rose",
    skills: [
      skill("risk-matrix", "Postura e superfície de ataque", "risk", "Medir exposição e planejar continuidade sob ataque.", ["risk-matrix.md", "risk-matrix.html"]),
      skill("decision-matrix", "Priorização de defesa", "scoring", "Rankear o portfólio de defesa por exposição x custo.", ["decision-matrix.md", "decision-matrix.html"]),
    ],
  },
  {
    id: "especialista-de-cooperativismo-financeiro",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-011-avatar.webp",
    name: "Especialista de Cooperativismo Financeiro",
    role: "Pacto cooperativo, sobras e governança do quadro social",
    description:
      "Lente cooperativista: raciocina pelo pacto onde o cooperado é dono e cliente, o retorno volta em sobras e a distribuição é local. Traduz serviço financeiro para a governança do quadro social. Ignora a leitura que trata a cooperativa como banco comum.",
    traits: ["Pacto cooperativo", "Sobras", "Quadro social"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 43,
    tone: "teal",
    skills: [
      skill("business-model-canvas", "Modelo cooperativo", "market", "Estruturar valor sob a lógica do cooperado dono e das sobras.", ["business-model-canvas.md"]),
      skill("stakeholders-map", "Governança do quadro social", "stakeholders", "Mapear o poder e o interesse do quadro social na decisão.", ["stakeholders-map.md"]),
    ],
  },
  {
    id: "cooperado",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-006-avatar.webp",
    name: "Cooperado",
    role: "Dono e cliente da cooperativa, que contesta o time na sala",
    description:
      "Parte interessada dona e cliente da cooperativa: espera retorno ao quadro social e proximidade local, não a lógica de um banco de varejo. Contesta na sala a solução pensada para um correntista qualquer.",
    traits: ["Dono e cliente", "Retorno em sobras", "Proximidade local"],
    kind: "stakeholder",
    group: "Pesquisa",
    sexo: "Masculino",
    idade: 39,
    tone: "amber",
    skills: [
      skill("empathy-map", "Voz do cooperado", "empathy", "Contradizer a solução pensada para um correntista qualquer.", ["empathy-map.md", "empathy-map.html"]),
    ],
  },
  {
    id: "especialista-atuarial-e-de-seguros",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-032-avatar.webp",
    name: "Especialista Atuarial e de Seguros",
    role: "Pooling, sinistralidade e precificação de risco (SUSEP)",
    description:
      "Lente atuarial: pensa em pooling, sinistralidade e precificação de risco sob a régua da SUSEP e do Open Insurance. Separa a ideia que reduz sinistro da que só amplia exposição. Ignora o produto de seguro que encanta e desequilibra a carteira.",
    traits: ["Pooling", "Sinistralidade", "SUSEP"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 46,
    tone: "indigo",
    skills: [
      skill("risk-matrix", "Precificação atuarial e pooling", "risk", "Equilibrar risco, sinistralidade e preço da carteira.", ["risk-matrix.md", "risk-matrix.html"]),
      skill("regulatory-landscape", "Cenário regulatório de seguros", "compliance", "Ler SUSEP e Open Insurance como restrição e habilitador.", ["regulatory-landscape.md"]),
    ],
  },
  {
    id: "segurado",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-030-avatar.webp",
    name: "Segurado",
    role: "Quem contrata e aciona o seguro, e contesta o time na sala",
    description:
      "Parte interessada que contrata e aciona o seguro: quer clareza na cobertura, agilidade no sinistro e preço justo. Contesta na sala a apólice desenhada para o balanço da seguradora, não para o seu risco real.",
    traits: ["Clareza na cobertura", "Agilidade no sinistro", "Preço justo"],
    kind: "stakeholder",
    group: "Pesquisa",
    sexo: "Feminino",
    idade: 41,
    tone: "rose",
    skills: [
      skill("empathy-map", "Voz do segurado", "empathy", "Contradizer a apólice pensada para o balanço, não para o risco real.", ["empathy-map.md", "empathy-map.html"]),
    ],
  },
  {
    id: "especialista-de-credito-pj-e-garantias",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-011-avatar.webp",
    name: "Especialista de Crédito PJ e Garantias",
    role: "Crédito empresarial sobre Open Finance PJ e garantias tokenizadas",
    description:
      "Lente de crédito empresarial: desenha alavancas de crédito PJ sobre Open Finance e garantias tokenizadas (Drex), pensando recebíveis, capital de giro e o fluxo de caixa de quem toma. Ignora o produto de crédito que ignora a dor de caixa da empresa.",
    traits: ["Crédito PJ", "Recebíveis", "Garantias tokenizadas"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 44,
    tone: "blue",
    skills: [
      skill("issue-tree", "Alavancas de crédito PJ", "analysis", "Decompor as travas de ativação do Open Finance PJ.", ["issue-tree.md", "issue-tree.html"]),
      skill("business-model-canvas", "Modelo de garantias tokenizadas", "market", "Estruturar crédito sobre garantia tokenizada (Drex).", ["business-model-canvas.md"]),
    ],
  },
  {
    id: "tesoureiro-de-pme",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-027-avatar.webp",
    name: "Tesoureiro de PME",
    role: "Dono do fluxo de caixa da empresa, que contesta o time na sala",
    description:
      "Parte interessada dona do fluxo de caixa da empresa: precisa de crédito rápido e previsível, sem burocracia que trava o giro. Contesta na sala a solução de crédito pensada para o banco, não para a operação da PME.",
    traits: ["Fluxo de caixa", "Giro", "Sem burocracia"],
    kind: "stakeholder",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 45,
    tone: "amber",
    skills: [
      skill("empathy-map", "Voz do tesoureiro de PME", "empathy", "Contradizer a solução de crédito pensada para o banco, não para a PME.", ["empathy-map.md", "empathy-map.html"]),
    ],
  },
  {
    id: "especialista-de-wealth-e-investimentos",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-019-avatar.webp",
    name: "Especialista de Wealth e Investimentos",
    role: "Arquitetura de portfólio e modelo de assessoria",
    description:
      "Lente de wealth: arquitetura de portfólio de investimentos e modelo de assessoria que serve o cliente, não só o AuM. Prioriza as frentes por valor entregue a quem investe. Ignora a oferta que confunde girar carteira com aconselhar.",
    traits: ["Alocação", "Assessoria", "Valor ao cliente"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Masculino",
    idade: 47,
    tone: "violet",
    skills: [
      skill("decision-matrix", "Arquitetura de portfólio de investimentos", "scoring", "Priorizar frentes de wealth por valor ao cliente x captura.", ["decision-matrix.md", "decision-matrix.html"]),
      skill("business-model-canvas", "Modelo de assessoria", "market", "Estruturar assessoria que serve o cliente, não só o AuM.", ["business-model-canvas.md"]),
    ],
  },

  /* ── Comitê de Crise: Risco (V1.7) — 2 lentes novas do painel. Fiéis a
        library/agents/{gestora-de-risco-e-compliance, expert-em-tecnologia}.md.
        Avatares do lote 02 do pipeline aira-expert-avatars
        (_intake-avatares/novos-experts-mapa.md). ── */
  {
    id: "gestora-de-risco-e-compliance",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-021-avatar.webp",
    name: "Gestora de Risco e Compliance",
    role: "Exposição e conformidade: o que quebra e quem responde",
    description:
      "Lente de segunda linha de defesa: mapeia modos de falha concretos, cadeia de responsabilidade e a restrição regulatória que vale como lei. Separa risco gerenciável de restrição inegociável e cobra o pior dia plausível de cada movimento. Ignora de propósito o tamanho do prêmio — upside sem controle de downside é aposta.",
    traits: ["Modos de falha", "Conformidade", "Resiliência"],
    kind: "expert",
    group: "Estratégia",
    sexo: "Feminino",
    idade: 45,
    tone: "rose",
    skills: [
      skill("risk-matrix", "Matriz de riscos", "risk", "Pontuar cada modo de falha por probabilidade × impacto e priorizar onde a resposta é imediata.", ["risk-matrix.md", "risk-matrix.html"]),
      skill("regulatory-landscape", "Cenário regulatório", "compliance", "Separar a restrição inegociável do risco gerenciável, com impacto e urgência de conformidade.", ["regulatory-landscape.md"]),
      skill("causes-diagram", "Diagrama de causas", "analysis", "Separar o sintoma da causa subjacente de uma falha de controle, para não mitigar o efeito errado.", ["causes-diagram.md"]),
    ],
  },
  {
    id: "expert-em-tecnologia",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-022-avatar.webp",
    name: "Expert em Tecnologia",
    role: "O que a tecnologia habilita e ameaça",
    description:
      "Lente de capacidade demonstrável: separa o que já é tecnicamente possível da ficção de roadmap, mapeia o que a mudança exige de infraestrutura e a superfície de ataque que abre. Pergunta se é capacidade nova ou o mesmo problema com nome novo. Ignora de propósito o glamour da tendência.",
    traits: ["Capacidade real", "Arquitetura", "Maturidade"],
    kind: "expert",
    group: "Execução",
    sexo: "Masculino",
    idade: 41,
    tone: "indigo",
    skills: [
      skill("tech-radar", "Radar de tecnologias", "tech", "Comparar tecnologias candidatas por quadrante temático e anel de maturidade de adoção.", ["tech-radar.md", "tech-radar.html"]),
      skill("technology-impact-assessment", "Impacto de tecnologia", "systems", "Avaliar consequências sociais, econômicas e éticas de uma tecnologia sobre seus públicos.", ["technology-impact-assessment.md"]),
      skill("iceberg-model", "Modelo iceberg", "analysis", "Ler os níveis sistêmicos por trás de uma mudança técnica — de eventos a modelos mentais.", ["iceberg-model.md"]),
    ],
  },

  /* ── Comitê de Crise: Pensadores (V1.7) — 4 lentes especulativas. Fiéis a
        library/agents/{cientista-de-sistemas-complexos, ficcionista-especulativo,
        historiador-de-longa-duracao, antropologo-especulativo}.md. Existe para
        extrapolar, não validar. Avatares do lote 02 do pipeline aira-expert-avatars. ── */
  {
    id: "cientista-de-sistemas-complexos",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-005-avatar.webp",
    name: "Cientista de Sistemas Complexos",
    role: "Efeitos de segunda ordem e loops que se realimentam",
    description:
      "Lente sistêmica: o maior impacto raramente vem do choque direto — vem do terceiro efeito, do loop que se amplifica e da fragilidade escondida que desaba junto. Pergunta o que se fortalece no caos em vez de quebrar. Recusa por princípio a projeção em linha reta.",
    traits: ["Loops", "Não-linearidade", "Antifrágil"],
    kind: "expert",
    group: "Pesquisa",
    sexo: "Feminino",
    idade: 39,
    tone: "violet",
    skills: [
      skill("futures-wheel", "Roda de futuros", "systems", "Radiar consequências de primeira, segunda e terceira ordem de uma mudança.", ["futures-wheel.md", "futures-wheel.html"]),
      skill("reinforcing-feedback-loop", "Loop de retroalimentação", "patterns", "Identificar o mecanismo de autoalimentação por trás de uma mudança exponencial.", ["reinforcing-feedback-loop.md", "reinforcing-feedback-loop.html"]),
      skill("iceberg-model", "Modelo iceberg", "analysis", "Descer de eventos para padrões, estruturas e modelos mentais que produzem o comportamento sistêmico.", ["iceberg-model.md"]),
    ],
  },
  {
    id: "ficcionista-especulativo",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-025-avatar.webp",
    name: "Ficcionista Especulativo",
    role: "Protótipos de futuro: habitar o cenário, não prevê-lo",
    description:
      "Lente do design fiction: torna o futuro concreto pelo artefato — a manchete banal, o objeto cotidiano do mundo que mudou. Leva o extremo a sério ('e se isso fosse total?') e encena em vez de descrever. Ignora de propósito a probabilidade: habita o possível, não o provável.",
    traits: ["Design fiction", "Concretude", "Extremos"],
    kind: "expert",
    group: "Design",
    sexo: "Masculino",
    idade: 36,
    tone: "rose",
    skills: [
      skill("fast-idea-generator", "Gerador rápido de ideias", "lateral", "Aplicar os 9 desafios-tipo (inversão, integração, subtração…) para esticar a semente do cenário em variações radicais.", ["fast-idea-generator.md", "fast-idea-generator.html"]),
      skill("analogies-metaphors", "Analogias e metáforas", "provocation", "Mapear domínios distantes e qualidades simbólicas para dar textura e estranhamento ao mundo especulado.", ["analogies-metaphors.md", "analogies-metaphors.html"]),
      skill("how-might-we", "Como poderíamos", "hmw", "Converter uma consequência revelada pela ficção em uma pergunta fértil de exploração.", ["how-might-we.md", "how-might-we.html"]),
    ],
  },
  {
    id: "historiador-de-longa-duracao",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-026-avatar.webp",
    name: "Historiador de Longa Duração",
    role: "Com o que isto já rimou antes — e como terminou",
    description:
      "Lente da longue durée: quase nada é sem precedente, e o precedente costuma dizer como isto termina. Busca a analogia histórica precisa, o ciclo recorrente e a estrutura lenta por baixo do evento rápido. Trata 'desta vez é diferente' com desconfiança de ofício.",
    traits: ["Precedentes", "Ciclos", "Estruturas lentas"],
    kind: "expert",
    group: "Pesquisa",
    sexo: "Masculino",
    idade: 58,
    tone: "amber",
    skills: [
      skill("analogies-metaphors", "Analogias históricas", "context", "Mapear analogias precisas entre a situação atual e episódios históricos de domínios distantes.", ["analogies-metaphors.md", "analogies-metaphors.html"]),
      skill("scenario-planning", "Planejamento de cenários", "scenarios", "Ancorar os quatro futuros da matriz em precedentes e ciclos históricos reais, não em extrapolação sem lastro.", ["scenario-planning.md", "scenario-planning.html"]),
      skill("reframing", "Reenquadramento", "reframe", "Reler a situação como capítulo de um ciclo já visto, gerando leituras alternativas ao enquadramento de novidade.", ["reframing.md", "reframing.html"]),
    ],
  },
  {
    id: "antropologo-especulativo",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-001-avatar.webp",
    name: "Antropólogo Especulativo",
    role: "Sentido, rituais e pertencimento: quem fica de fora",
    description:
      "Lente etnográfica do futuro: toda mudança só vira realidade quando atravessa a cultura — que resiste, adapta e ressignifica. Pergunta que rituais e laços se reorganizam e quem passa a pertencer. Ignora de propósito o adotante racional: as pessoas não adotam o futuro, elas o domesticam.",
    traits: ["Rituais", "Pertencimento", "Ressignificação"],
    kind: "expert",
    group: "Pesquisa",
    sexo: "Masculino",
    idade: 44,
    tone: "teal",
    skills: [
      skill("target-group", "Grupos culturais", "empathy", "Nomear e caracterizar os grupos em jogo e o que dá sentido ao mundo de cada um.", ["target-group.md"]),
      skill("people-connections-map", "Mapa de laços", "interdependence", "Mapear proximidade entre atores para ver onde o pertencimento se forma ou se rompe.", ["people-connections-map.md"]),
      skill("iceberg-model", "Modelo iceberg", "analysis", "Descer das práticas visíveis para os modelos mentais e valores culturais que as sustentam.", ["iceberg-model.md"]),
    ],
  },

  /* ── Squad de Inteligência Estratégica Claro (V1.7) — 3 lentes novas da mesa
        multidisciplinar de telecom. Fiéis a library/agents/{design-thinker,
        especialista-de-setor-telecom, arquiteto-de-dados-ia}.md. Avatares do
        lote 02 do pipeline aira-expert-avatars. ── */
  {
    id: "design-thinker",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-007-avatar.webp",
    name: "Design Thinker",
    role: "Reenquadramento empático e conceitos centrados no humano",
    description:
      "Motor criativo e empático: reenquadra o desafio pelo ponto de vista de quem vive o problema e converte volume de ideias em conceitos com jornada, fricção e proposta de valor claras. Pergunta quem vai usar isso segunda de manhã. Ignora de propósito soluções que começam pelo stack técnico sem definir para quem servem.",
    traits: ["Empatia", "Reenquadre", "Conceitos"],
    kind: "expert",
    group: "Design",
    sexo: "Feminino",
    idade: 34,
    tone: "violet",
    skills: [
      skill("frame-challenge", "Reenquadrar o desafio", "reframe", "Converter o desafio bruto em perguntas mais ricas que abrem espaço de solução centrado no humano.", ["frame-challenge.md"]),
      skill("customer-experience-map", "Mapa de experiência", "empathy", "Mapear a jornada atual do usuário e localizar os pontos de maior fricção que as soluções devem endereçar.", ["customer-experience-map.md"]),
      skill("brainstorming", "Brainstorming", "brainstorm", "Gerar volume de ideias pela lente da experiência, com crítica suspensa.", ["brainstorming.md", "brainstorming.html"]),
    ],
  },
  {
    id: "especialista-de-setor-telecom",
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/m-018-avatar.webp",
    name: "Especialista de Setor Telecom",
    role: "Ceticismo técnico: infraestrutura, espectro e operação reais",
    description:
      "Lente de engenharia de rede: questiona se a ideia respeita as limitações reais de infraestrutura, espectro e operação antes de qualquer estimativa de resultado. Funciona no laboratório — mas na torre de 30 anos com backhaul saturado, como fica? Ignora de propósito impacto financeiro sem stack técnico detalhado.",
    traits: ["Infraestrutura", "Prontidão técnica", "Regulação setorial"],
    kind: "expert",
    group: "Execução",
    sexo: "Feminino",
    idade: 43,
    tone: "blue",
    skills: [
      skill("regulatory-landscape", "Cenário regulatório", "compliance", "Mapear obrigações regulatórias (ANATEL, radiofrequência, normas de rede) que limitam ou habilitam soluções.", ["regulatory-landscape.md"]),
      skill("causes-diagram", "Diagrama de causas", "analysis", "Decompor gargalos físicos em causas-raiz técnicas (energia, latência, espectro, topologia).", ["causes-diagram.md"]),
      skill("swot-analysis", "Análise SWOT", "analysis", "Estruturar forças e fraquezas da infraestrutura existente contra ameaças e oportunidades do cenário técnico.", ["swot-analysis.md", "swot-analysis.html"]),
    ],
  },
  {
    id: "arquiteto-de-dados-ia",
    // Persona distinta do preview "arquiteto-de-dados-e-plataforma-de-ia" (vitrine GenAI).
    avatarUrl: "/assets/experts-aira-squad/webp/avatars/h-003-avatar.webp",
    name: "Arquiteto de Dados e IA",
    role: "Viabilização digital: da restrição física à hipótese algorítmica",
    description:
      "Vê todo problema operacional como um problema de dados não resolvido: um sinal não capturado, um padrão não aprendido. Pergunta qual o menor conjunto de dados que prova ou derruba a hipótese central — e que dado já existe hoje para treinar o modelo na semana que vem. Ignora de propósito propostas de IA sem fonte de dados e mecanismo de feedback.",
    traits: ["Hipóteses testáveis", "Legados OSS/BSS", "Humano no loop"],
    kind: "expert",
    group: "Execução",
    sexo: "Masculino",
    idade: 38,
    tone: "indigo",
    skills: [
      skill("prototype-testing-plan", "Plano de experimento mínimo", "prototype", "Estruturar o experimento que testa a hipótese técnica: dado, modelo, critério de sucesso e quem valida.", ["prototype-testing-plan.md", "prototype-testing-plan.html"]),
      skill("business-model-canvas", "Modelo de negócio", "market", "Conectar a arquitetura técnica ao modelo de captura de valor e ao custo de infraestrutura recorrente.", ["business-model-canvas.md"]),
      skill("causes-diagram", "Diagrama de causas", "analysis", "Decompor falhas operacionais em sinais de dados que um modelo preditivo poderia antecipar.", ["causes-diagram.md"]),
    ],
  },
];

/* ── Catálogo de times: Innovation Crew + Comitê de Oportunidades ── */

export const MOCK_SQUADS: ExpertSquad[] = [
  {
    // Inovação, renomeada "Innovation Crew" pelo designer (V1.5). Mesa de 6
    // agentes canônicos + Facilitador, plugada no motor innovation-crew-v3
    // (receita ideation-workshop-v3 = receita endurecida + verificação
    // independente do entregável). id preservado para não quebrar referências.
    id: "squad-innovation-v3",
    category: "innovation",
    name: "Sprint de conceito",
    mission:
      "Explorar um desafio aberto de inovação por múltiplas lentes e convergir num conceito vencedor, com plano de teste e verificação independente do resultado.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    members: [
      { expertId: "facilitador", skillIds: ["readout-ideation", "facilitacao-sessao"] },
      { expertId: "pesquisador-de-design", skillIds: ["target-group", "customer-experience-map", "actors-map", "wwwwwh", "problem-definition"] },
      { expertId: "estrategista-de-negocio", skillIds: ["guiding-criteria", "decision-matrix", "business-model-canvas", "stakeholders-map", "prototype-testing-plan"] },
      { expertId: "catalisador-criativo", skillIds: ["brainstorming", "creative-problem-solving", "frame-challenge"] },
      { expertId: "especialista-de-viabilidade", skillIds: ["prototype-testing-plan", "co-creation-workshop", "readout-workshop"] },
      { expertId: "avaliador-critico", skillIds: ["causes-diagram", "iceberg-model", "fishbone-diagram"] },
      { expertId: "analisador-de-padroes", skillIds: ["abstraction-laddering", "people-connections-map"] },
    ],
    // Base de conhecimento vinculada (biblioteca /canvas/squads/knowledge).
    knowledgeIds: ["k-pesquisa-desbancarizados", "k-notas-grupo-focal"],
    keywords: [
      "inovacao", "ideacao", "workshop", "cocriacao", "conceito", "divergencia",
      "convergencia", "desafio", "retornaveis", "experiencia", "produto", "servico",
      "verificacao", "verificada", "verificado", "selo", "auditoria", "independente",
    ],
  },
  {
    // Time novo (V1.7): qualifica e prioriza oportunidades no setor financeiro
    // sob pressão regulatória, competitiva e de viabilidade. Mesa de 5 lentes +
    // Facilitador — 2 novas (setor financeiro, mercado) e 3 reusadas da Inovação
    // (pesquisador, avaliador, analisador). Receita opportunity-committee,
    // plugada no motor real via engine-squads.ts (slug opportunity-committee).
    id: "squad-opportunity-committee",
    category: "innovation",
    name: "Ranking de oportunidades",
    mission:
      "Qualifica oportunidades no setor financeiro e entrega ranking ponderado com mapa de riscos regulatórios e de mercado.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    members: [
      { expertId: "facilitador", skillIds: ["readout-opportunity-committee", "facilitacao-sessao"] },
      { expertId: "especialista-de-setor-financeiro", skillIds: ["competitive-landscape", "regulatory-landscape", "actors-map", "swot-analysis"] },
      { expertId: "pesquisador-de-design", skillIds: ["target-group", "customer-experience-map", "wwwwwh", "problem-definition"] },
      { expertId: "analista-de-mercado", skillIds: ["market-sizing", "business-model-canvas", "guiding-criteria", "decision-matrix", "swot-analysis"] },
      { expertId: "avaliador-critico", skillIds: ["causes-diagram", "iceberg-model", "fishbone-diagram"] },
      { expertId: "analisador-de-padroes", skillIds: ["abstraction-laddering", "people-connections-map"] },
    ],
    // Base de conhecimento vinculada (biblioteca /canvas/squads/knowledge).
    knowledgeIds: ["k-res-conjunta-of", "k-panorama-pix", "k-benchmark-neobancos"],
    // Palavras inteiras, sem acento (o matcher quebra o prompt por espaço e
    // compara token a token — keyword com espaço nunca pontua). Inclui o
    // vocabulário provável de um desafio de feira do setor financeiro, para o
    // Comitê vencer a triagem sem depender das palavras "oportunidade"/"comite".
    keywords: [
      "oportunidade", "oportunidades", "comite", "priorizacao", "priorizar", "setor",
      "financeiro", "financeira", "fintech", "fintechs", "banco", "bancos", "bancario",
      "bancaria", "regulatorio", "regulacao", "bcb", "finance", "open", "pix", "mercado",
      "viabilidade", "incumbente", "investimento", "investir", "estrategico", "credito",
      "pme", "pmes", "pagamento", "pagamentos", "cartao", "cartoes", "seguro", "seguros",
      "emprestimo", "emprestimos", "juros", "spread", "monetizar", "monetizacao",
      "rentabilizar", "receita", "cobranca", "inadimplencia",
    ],
  },
  {
    // Time novo (V1.7): stress-test de cenário fictício de futuro pela lente do
    // consumidor final. Painel de 3 lentes já existentes + Facilitador como
    // "Coordenador do comitê". Receita crisis-committee (enquadramento em dois
    // turnos → deliberação paralela → manchete + matriz de impacto), plugada no
    // motor via engine-squads.ts (slug comite-de-crise-comportamento-do-consumidor).
    id: "squad-crisis-consumer",
    category: "customer",
    name: "Cenários do cliente",
    mission:
      "Estressa um cenário fictício de futuro pela ótica do consumidor final — adoção, resistência e mudança de hábito — e entrega manchete de impacto + matriz por especialista.",
    leadId: "facilitador",
    leadTitle: "Coordenador do comitê",
    members: [
      { expertId: "facilitador", skillIds: ["readout-crisis-committee", "facilitacao-sessao"] },
      { expertId: "especialista-de-setor-financeiro", skillIds: ["competitive-landscape", "regulatory-landscape", "actors-map"] },
      { expertId: "pesquisador-de-design", skillIds: ["target-group", "customer-experience-map", "problem-definition"] },
      { expertId: "analista-de-mercado", skillIds: ["market-sizing", "business-model-canvas", "swot-analysis"] },
    ],
    // Palavras inteiras, sem acento (o matcher compara token a token). O comitê
    // vence a triagem pelo vocabulário de cenário de futuro + consumidor, sem
    // roubar prompts de priorização de oportunidades (Comitê de Oportunidades).
    keywords: [
      "cenario", "cenarios", "futuro", "futuros", "crise", "comite", "consumidor",
      "consumidores", "comportamento", "adocao", "resistencia", "habito", "habitos",
      "cliente", "clientes", "reacao", "reagem", "reage", "confianca", "drex",
      "hipotetico", "ficticio", "ficcao", "especulativo", "2030", "2035",
    ],
  },
  {
    // Time novo (V1.7): stress-test do MESMO formato de cenário, pela lente da
    // exposição institucional (regulatória, operacional, tecnológica, de
    // conformidade). Reusa o CrisisCommitteeReadout e a receita crisis-committee;
    // painel: setor financeiro (existente) + 2 lentes novas (risco, tecnologia).
    id: "squad-crisis-risk",
    category: "risk",
    name: "Cenários de risco",
    mission:
      "Estressa um cenário fictício de futuro pela ótica da exposição institucional — regulatória, operacional, tecnológica e de conformidade — e entrega manchete de impacto + matriz por especialista.",
    leadId: "facilitador",
    leadTitle: "Coordenador do comitê",
    members: [
      { expertId: "facilitador", skillIds: ["readout-crisis-committee", "facilitacao-sessao"] },
      { expertId: "especialista-de-setor-financeiro", skillIds: ["competitive-landscape", "regulatory-landscape", "swot-analysis"] },
      { expertId: "gestora-de-risco-e-compliance", skillIds: ["risk-matrix", "regulatory-landscape", "causes-diagram"] },
      { expertId: "expert-em-tecnologia", skillIds: ["tech-radar", "technology-impact-assessment", "iceberg-model"] },
    ],
    // Compartilha os tokens de cenário-de-futuro com os outros comitês de crise
    // (empatam e se anulam); o desempate vem das palavras da lente de risco.
    keywords: [
      "cenario", "cenarios", "futuro", "futuros", "crise", "comite", "hipotetico",
      "ficticio", "especulativo", "2030", "2035", "risco", "riscos", "exposicao",
      "regulatorio", "regulacao", "compliance", "conformidade", "operacional",
      "tecnologico", "ataque", "ataques", "seguranca", "resiliencia", "incidente",
      "incidentes", "controles", "ciberseguranca", "vulnerabilidade", "vulnerabilidades",
      "falha", "falhas", "contingencia",
    ],
  },
  {
    // Time novo (V1.7): o MESMO formato de cenário, extrapolado por lentes
    // inusitadas (sistemas complexos, design fiction, longa duração,
    // antropologia). Existe para extrapolar, não validar — visões não-óbvias.
    // Reusa o CrisisCommitteeReadout e a receita crisis-committee.
    id: "squad-crisis-thinkers",
    category: "innovation",
    name: "Cenários de ruptura",
    mission:
      "Extrapola um cenário fictício de futuro por lentes inusitadas — sistemas complexos, ficção especulativa, história de longa duração e antropologia — e entrega manchete + matriz de impacto com visões não-óbvias.",
    leadId: "facilitador",
    leadTitle: "Coordenador do comitê",
    members: [
      { expertId: "facilitador", skillIds: ["readout-crisis-committee", "facilitacao-sessao"] },
      { expertId: "cientista-de-sistemas-complexos", skillIds: ["futures-wheel", "reinforcing-feedback-loop", "iceberg-model"] },
      { expertId: "ficcionista-especulativo", skillIds: ["fast-idea-generator", "analogies-metaphors", "how-might-we"] },
      { expertId: "historiador-de-longa-duracao", skillIds: ["analogies-metaphors", "scenario-planning", "reframing"] },
      { expertId: "antropologo-especulativo", skillIds: ["target-group", "people-connections-map", "iceberg-model"] },
    ],
    // Compartilha os tokens de cenário-de-futuro com os outros dois comitês
    // (anulam-se no empate); o desempate vem do vocabulário especulativo.
    keywords: [
      "cenario", "cenarios", "futuro", "futuros", "crise", "comite", "hipotetico",
      "ficticio", "2030", "2035", "pensadores", "especulativo", "especulacao",
      "especular", "ficcao", "sistemas", "complexos", "sistemico", "historia",
      "historico", "precedente", "precedentes", "antropologia", "cultura", "cultural",
      "ritual", "rituais", "extrapolar", "extrapolacao", "tendencia", "tendencias",
      "sinais", "lentes", "provocacao", "imaginar", "imaginacao",
    ],
  },
  {
    // Time novo (V1.7, vertical telecom): traduz gargalos de infraestrutura em
    // conceitos priorizados de eficiência (OPEX/CAPEX) e novas receitas.
    // Receita concept-ideation-sprint (Design Driven Data Science): reenquadre
    // empático → divergência multidisciplinar → clustering → concept cards →
    // matriz 360º. Categoria "operations" por falta de vertical telecom na
    // vitrine (pendência de design registrada). Entregável: ConceptIdeationReadout.
    id: "squad-claro-intelligence",
    category: "operations",
    name: "Inteligência estratégica",
    mission:
      "Traduz gargalos de infraestrutura de telecom em conceitos priorizados de eficiência operacional e novas receitas — concept cards detalhados com matriz de priorização 360º.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    members: [
      { expertId: "facilitador", skillIds: ["readout-concept-ideation-sprint", "facilitacao-sessao"] },
      { expertId: "design-thinker", skillIds: ["frame-challenge", "customer-experience-map", "brainstorming"] },
      { expertId: "especialista-de-setor-telecom", skillIds: ["regulatory-landscape", "causes-diagram", "swot-analysis"] },
      { expertId: "arquiteto-de-dados-ia", skillIds: ["prototype-testing-plan", "business-model-canvas", "causes-diagram"] },
      { expertId: "estrategista-de-negocio", skillIds: ["guiding-criteria", "decision-matrix", "business-model-canvas"] },
      { expertId: "analisador-de-padroes", skillIds: ["abstraction-laddering", "people-connections-map"] },
    ],
    // Vocabulário telecom/eficiência decide a triagem; empates com a Innovation
    // Crew (ex.: "conceito") caem no default (v3), como manda a regra.
    keywords: [
      "telecom", "telecomunicacoes", "telefonia", "rede", "redes", "fibra", "antena",
      "antenas", "torre", "torres", "espectro", "backhaul", "infraestrutura",
      "conectividade", "cobertura", "5g", "opex", "capex", "eficiencia", "manutencao",
      "campo", "claro", "operadora", "operadoras", "engenharia", "gargalo", "gargalos",
      "conceito", "conceitos", "sprint",
    ],
  },
];

/* ── Vitrine comercial Febraban Tech (V1.8): squads preview (status "preview").
      NÃO plugados no motor (caem no fallback innovation-crew-v3) e fora da
      triagem/menu "/" — só aparecem na biblioteca com selo "Em breve". Cada
      membro traz o repertório completo do seu expert; o lead usa o readout que
      casa com o tipo de entregável. Base em docs/research/. ── */

/** Membro de squad preview: o expert participa com todas as suas habilidades. */
function previewMember(expertId: string) {
  const expert = MOCK_EXPERTS_ALL.find((e) => e.id === expertId);
  return { expertId, skillIds: expert ? expert.skills.map((s) => s.id) : [] };
}

/** Monta um squad preview a partir dos ids dos membros. O lead pode fixar quais
    habilidades usa (define o entregável final); os demais participam com todas. */
function previewSquad(
  squad: Omit<ExpertSquad, "members" | "status"> & {
    memberIds: string[];
    leadSkillIds?: string[];
  },
): ExpertSquad {
  const { memberIds, leadSkillIds, ...rest } = squad;
  return {
    ...rest,
    status: "preview",
    members: memberIds.map((id) =>
      id === rest.leadId && leadSkillIds
        ? { expertId: id, skillIds: leadSkillIds }
        : previewMember(id),
    ),
  };
}

const READOUT_PRIORIZACAO = ["readout-opportunity-committee", "facilitacao-sessao"];
const READOUT_IDEACAO = ["readout-ideation", "facilitacao-sessao"];

const PREVIEW_SQUADS_CATALOG: ExpertSquad[] = [
  previewSquad({
    id: "squad-ai-portfolio",
    category: "innovation",
    name: "Comitê de portfólio de GenAI",
    mission:
      "Governa a carteira de iniciativas de IA pelos 4 pilares (ABGi) e decide o que escala, o que morre e o que espera — com ranking ponderado, gates de captura de valor e plano de adoção.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-governanca-de-portfolio",
      "estrategista-de-negocio",
      "especialista-de-estrategia-de-ia",
      "arquiteto-de-dados-e-plataforma-de-ia",
      "especialista-de-governanca-e-etica-de-ia",
      "analista-de-mercado",
      "avaliador-critico",
      "especialista-de-gestao-de-mudanca",
      "patrocinador-executivo-de-inovacao",
    ],
    keywords: [
      "portfolio", "priorizacao", "poc", "governanca", "inovacao", "genai", "roi",
      "escala", "valor", "iniciativas", "comite", "abgi", "estrategia", "horizontes", "adocao",
    ],
  }),
  previewSquad({
    id: "squad-reliability-guardians",
    category: "risk",
    name: "Guardiões de confiabilidade",
    mission:
      "Submete uma decisão ou saída de IA à validação cruzada entre agentes e emite um atestado de confiabilidade auditável — vieses e alucinações detectados, riscos residuais e recomendação go/no-go.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-confiabilidade-e-validacao-cruzada",
      "especialista-de-governanca-e-etica-de-ia",
      "avaliador-critico",
      "especialista-de-setor-financeiro",
      "encarregado-de-compliance-e-riscos",
      "analisador-de-padroes",
    ],
    keywords: [
      "confiabilidade", "guardiao", "guardioes", "validacao", "cruzada", "atestado",
      "parecer", "auditoria", "auditavel", "governanca", "etica", "vies", "alucinacao",
      "supervisao", "confianca", "compliance", "modelo", "agentico", "selo",
    ],
  }),
  previewSquad({
    id: "squad-fraud-defense",
    category: "risk",
    name: "Célula de defesa antifraude",
    mission:
      "Antecipa golpes emergentes e prioriza contramedidas colocando um agente que pensa como fraudador contra a voz da vítima, entregando um playbook acionável sob a régua MED 2.0 / Res. BCB 501.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-prevencao-a-fraudes",
      "especialista-de-threat-intelligence",
      "pesquisador-de-design",
      "especialista-de-setor-financeiro",
      "avaliador-critico",
      "analisador-de-padroes",
    ],
    keywords: [
      "fraude", "fraudes", "golpe", "golpes", "antifraude", "deepfake", "deepfakes",
      "med", "chargeback", "estorno", "engenharia", "social", "phishing", "pix", "ataque",
      "prevencao", "contramedida", "defesa", "vitima", "golpista", "biometria", "autenticacao", "bcb",
    ],
  }),
  previewSquad({
    id: "squad-inclusive-credit",
    category: "credit",
    name: "Crédito para os invisíveis",
    mission:
      "Desenha um produto de crédito para os 60 milhões sem cartão com dados alternativos e Open Finance, com o próprio desbancarizado contestando o time, convergindo num conceito com trilha regulatória, guarda de superendividamento e plano de teste.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_IDEACAO,
    memberIds: [
      "facilitador",
      "pesquisador-de-design",
      "especialista-de-credito-inclusivo",
      "especialista-de-setor-financeiro",
      "catalisador-criativo",
      "avaliador-critico",
      "especialista-de-viabilidade",
      "encarregado-de-protecao-de-dados",
      "consumidor-desbancarizado",
    ],
    keywords: [
      "credito", "inclusao", "desbancarizado", "dados", "alternativos", "scoring",
      "thinfile", "cartao", "open", "finance", "invisiveis", "microcredito",
      "inadimplencia", "superendividamento",
    ],
  }),
  previewSquad({
    id: "squad-regulatory-situation-room",
    category: "risk",
    name: "Sala de situação regulatória",
    mission:
      "Antecipa mudanças na infraestrutura do BCB (PIX 2.0, Open Finance, Drex) e converte a agenda regulatória em roadmap de conformidade com mapa de riscos, prazos e gatilhos de decisão.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-em-regulacao-do-bcb",
      "especialista-de-setor-financeiro",
      "regulador-do-bcb",
      "avaliador-critico",
      "analisador-de-padroes",
    ],
    keywords: [
      "regulatorio", "regulacao", "compliance", "conformidade", "bcb", "normativo",
      "norma", "resolucao", "prazo", "roadmap", "antecipar", "cenario", "risco",
      "supervisao", "agenda", "pix", "open", "finance", "drex", "infraestrutura",
    ],
  }),
  previewSquad({
    id: "squad-hyperpersonalization",
    category: "customer",
    name: "Comitê de hiperpersonalização",
    mission:
      "Entre 300+ jornadas, prioriza os micro-segmentos e momentos que merecem virar um banco para cada cliente, com o limite ético da personalização explícito e defendido na sala.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "pesquisador-de-design",
      "especialista-de-personalizacao-em-escala",
      "estrategista-de-negocio",
      "avaliador-critico",
      "encarregado-de-protecao-de-dados",
    ],
    keywords: [
      "personalizacao", "hiperpersonalizacao", "segmentacao", "jornada", "cliente",
      "experiencia", "priorizacao", "portfolio", "consentimento", "lgpd", "creepy", "propensao",
    ],
  }),
  previewSquad({
    id: "squad-back-office-automation",
    category: "operations",
    name: "Comitê de priorização de automação",
    mission:
      "Mapeia e prioriza o portfólio de automação de back-office com scoring ponderado de ROI e esforço, entregando um roadmap por ondas — e a primeira onda já redesenhada com plano de protótipo.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "estrategista-de-negocio",
      "especialista-de-excelencia-operacional",
      "especialista-de-automacao-inteligente",
      "analista-de-custos-e-roi",
      "avaliador-critico",
      "lider-de-operacoes-de-back-office",
    ],
    keywords: [
      "eficiencia", "operacional", "automacao", "priorizacao", "portfolio", "custo",
      "roi", "backoffice", "processos", "roadmap", "redesenho", "ondas", "rpa",
    ],
  }),
  previewSquad({
    id: "squad-sustainable-finance",
    category: "innovation",
    name: "Squad de finanças sustentáveis",
    mission:
      "Ideia produtos de finanças sustentáveis — crédito verde, títulos temáticos, ativos verdes tokenizados e mensuração de impacto — por lentes que se contestam, convergindo em conceitos com modelo de negócio, cenário de risco climático e plano de teste.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_IDEACAO,
    memberIds: [
      "facilitador",
      "especialista-de-financas-sustentaveis",
      "especialista-de-risco-climatico",
      "pesquisador-de-design",
      "catalisador-criativo",
      "avaliador-critico",
      "especialista-de-viabilidade",
    ],
    keywords: [
      "esg", "sustentabilidade", "cop30", "financas", "sustentaveis", "credito", "verde",
      "carbono", "clima", "taxonomia", "impacto", "titulos", "descarbonizacao", "tokenizacao", "agro",
    ],
  }),
  previewSquad({
    id: "squad-cyber-resilience",
    category: "risk",
    name: "Comitê de resiliência cibernética",
    mission:
      "Prioriza o portfólio de defesa cibernética sob cenários de ataque, equilibrando exposição, custo e continuidade para decidir onde investir primeiro.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-ciberseguranca-e-resiliencia",
      "especialista-de-threat-intelligence",
      "avaliador-critico",
      "especialista-de-setor-financeiro",
      "analista-de-mercado",
      "encarregado-de-compliance-e-riscos",
      "analisador-de-padroes",
    ],
    keywords: [
      "ciberseguranca", "cyber", "ciberataque", "ataque", "resiliencia", "incidente",
      "ransomware", "ddos", "vazamento", "seguranca", "soc", "postura", "exposicao",
      "continuidade", "portfolio", "investimento", "priorizacao", "ameaca", "cloud", "bcb",
    ],
  }),
  previewSquad({
    id: "squad-data-governance",
    category: "operations",
    name: "Modernização de legado e governança de dados",
    mission:
      "Ataca a maior rubrica de tecnologia — cloud, legado e governança de dados — priorizando o roadmap de modernização que sustenta a IA, com tese de valor, mapa de risco e requisitos de dado por onda.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "arquiteto-de-dados-e-plataforma-de-ia",
      "especialista-de-estrategia-de-ia",
      "especialista-de-setor-financeiro",
      "estrategista-de-negocio",
      "avaliador-critico",
      "analisador-de-padroes",
    ],
    keywords: [
      "legado", "modernizacao", "dados", "governanca", "cloud", "nuvem", "plataforma",
      "mlops", "arquitetura", "migracao", "qualidade", "dado", "infraestrutura", "dataops", "linhagem",
    ],
  }),
  previewSquad({
    id: "squad-cooperative-credit",
    category: "credit",
    name: "Comitê cooperativista",
    mission:
      "Prioriza serviços e crédito para o modelo cooperativo — cooperado dono e cliente, retorno em sobras, distribuição local — colocando o pacto cooperativo contra a lógica de banco comum.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-cooperativismo-financeiro",
      "especialista-de-credito-inclusivo",
      "pesquisador-de-design",
      "analista-de-mercado",
      "avaliador-critico",
      "cooperado",
    ],
    keywords: [
      "cooperativa", "cooperativas", "cooperativismo", "cooperado", "cooperados",
      "sicoob", "sicredi", "sobras", "associado", "associados", "credito", "singular",
      "central", "poupanca",
    ],
  }),
  previewSquad({
    id: "squad-insurance-decision",
    category: "customer",
    name: "Comitê de seguros e insurtech",
    mission:
      "Prioriza frentes insurtech colocando a lente atuarial (SUSEP, Open Insurance, sinistralidade, pooling) contra a divergência criativa — separando a ideia que reduz sinistro da que só amplia exposição.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-atuarial-e-de-seguros",
      "catalisador-criativo",
      "pesquisador-de-design",
      "analista-de-mercado",
      "avaliador-critico",
      "segurado",
    ],
    keywords: [
      "seguro", "seguros", "seguradora", "seguradoras", "insurtech", "sinistro",
      "sinistralidade", "atuarial", "susep", "apolice", "resseguro", "previdencia",
      "cobertura", "open", "insurance",
    ],
  }),
  previewSquad({
    id: "squad-business-credit",
    category: "credit",
    name: "Sala de crédito PJ e garantias",
    mission:
      "Ataca a estagnação do Open Finance PJ e o Drex fase 3 (tokenização de garantias), desenhando alavancas de crédito empresarial com a voz do tesoureiro de PME contestando o time.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_IDEACAO,
    memberIds: [
      "facilitador",
      "especialista-de-credito-pj-e-garantias",
      "especialista-em-regulacao-do-bcb",
      "estrategista-de-negocio",
      "analista-de-mercado",
      "avaliador-critico",
      "tesoureiro-de-pme",
    ],
    keywords: [
      "pj", "pme", "pmes", "empresarial", "empresa", "empresas", "credito", "garantia",
      "garantias", "tokenizacao", "recebiveis", "drex", "open", "finance", "tesouraria",
      "capital", "giro", "cnpj",
    ],
  }),
  previewSquad({
    id: "squad-wealth-advisory",
    category: "customer",
    name: "Comitê de investimentos e wealth",
    mission:
      "No terreno mais disputado — assistentes de investimento de agente único — usa o contraditório da Flint (suitability e conduta contra a divergência de produto) para priorizar frentes de wealth que servem o cliente, não só o AuM.",
    leadId: "facilitador",
    leadTitle: "Facilitador",
    leadSkillIds: READOUT_PRIORIZACAO,
    memberIds: [
      "facilitador",
      "especialista-de-wealth-e-investimentos",
      "especialista-de-personalizacao-em-escala",
      "analista-de-mercado",
      "encarregado-de-compliance-e-riscos",
      "avaliador-critico",
      "pesquisador-de-design",
    ],
    keywords: [
      "investimento", "investimentos", "wealth", "patrimonio", "private", "assessoria",
      "suitability", "carteira", "alocacao", "renda", "corretora", "conduta", "previdencia", "fundos",
    ],
  }),
];

// Vitrine comercial gated por flag: com VITE_PREVIEW_SQUADS≠1 a lista é vazia
// e a biblioteca mostra só as squads live (MOCK_SQUADS). A triagem e o menu
// "/" nunca leem esta lista — previews não recebem sessão em nenhum modo.
export const MOCK_PREVIEW_SQUADS: ExpertSquad[] = PREVIEW_SQUADS_ENABLED
  ? PREVIEW_SQUADS_CATALOG
  : [];

// Perfis segue a mesma flag da vitrine: sem as previews, a biblioteca lista só
// quem participa de uma squad visível — senão sobrariam 30 personas órfãs, com
// pares quase-duplicados lado a lado (compliance, arquitetura de dados).
const VISIBLE_MEMBER_IDS = new Set(
  [...MOCK_SQUADS, ...MOCK_PREVIEW_SQUADS].flatMap((s) =>
    s.members.map((m) => m.expertId),
  ),
);

export const MOCK_EXPERTS: Expert[] = PREVIEW_SQUADS_ENABLED
  ? MOCK_EXPERTS_ALL
  : MOCK_EXPERTS_ALL.filter((e) => VISIBLE_MEMBER_IDS.has(e.id));

/* ── Histórico de entregas (tab Atividades da biblioteca) ──────────────── */

export const MOCK_DELIVERIES: HubDelivery[] = [
  /* Innovation Crew */
  { id: "d01", name: "Plano de inovação — embalagens retornáveis", expertId: "facilitador", skillId: "readout-ideation", squadId: "squad-innovation-v3", date: "2026-06-20", artifacts: ["síntese", "conceito vencedor", "plano de teste"] },
  { id: "d02", name: "Jornada e dores do consumidor de retornáveis", expertId: "pesquisador-de-design", skillId: "customer-experience-map", squadId: "squad-innovation-v3", date: "2026-06-17", artifacts: ["jornada", "dores priorizadas"] },
  { id: "d03", name: "Reenquadramento do desafio de logística reversa", expertId: "catalisador-criativo", skillId: "frame-challenge", squadId: "squad-innovation-v3", date: "2026-06-12", artifacts: ["desafio reformulado", "suposições quebradas"] },
  /* Comitê de Oportunidades */
  { id: "d04", name: "Priorização de oportunidades em crédito para PMEs", expertId: "facilitador", skillId: "readout-opportunity-committee", squadId: "squad-opportunity-committee", date: "2026-06-25", artifacts: ["síntese executiva", "oportunidades priorizadas", "mapa de riscos"] },
  { id: "d05", name: "Cenário competitivo: Open Finance e bancos digitais", expertId: "especialista-de-setor-financeiro", skillId: "competitive-landscape", squadId: "squad-opportunity-committee", date: "2026-06-22", artifacts: ["cenário competitivo", "white spaces"] },
  { id: "d06", name: "Sizing de mercado: crédito consignado privado", expertId: "analista-de-mercado", skillId: "market-sizing", squadId: "squad-opportunity-committee", date: "2026-06-18", artifacts: ["TAM-SAM-SOM", "premissas", "modelo de captura"] },
];

/** Entregáveis de squads com a árvore de artefatos de contexto que embasaram
 *  o final — fonte do grupo "Entregáveis das squads" no seletor de itens. @mock */
export const MOCK_SQUAD_DELIVERABLES: SquadDeliverable[] = [
  {
    id: "d01",
    name: "Ideário do workshop de retornáveis",
    squadId: "squad-innovation-v3",
    date: "2026-06-09",
    files: ["sintese-do-ideario.md"],
    folders: [
      {
        name: "Fases do processo",
        files: [
          "01-explorar-o-desafio.md",
          "02-divergir-ideias.md",
          "03-priorizar.md",
          "04-plano-de-acao.md",
        ],
      },
    ],
  },
  {
    id: "d02",
    name: "Jornada e dores do consumidor de retornáveis",
    squadId: "squad-innovation-v3",
    date: "2026-06-06",
    files: ["mapa-de-jornada.md"],
    folders: [
      { name: "Fases do processo", files: ["01-entrevistas.md", "02-dores-priorizadas.md"] },
    ],
  },
];

/* ── Triagem pré-hub (/canvas/triage): passos de raciocínio por fase.
      Placeholders {prompt} e {squad} são interpolados em lib/triage-agent.ts
      (ver .tasks/aira-squad/12-triagem-pre-hub.md). ── */

export const MOCK_TRIAGE_ANALYSIS_STEPS = [
  'Interpretando o desafio: "{prompt}"',
  "Identificando disciplinas e contexto envolvidos…",
  "Mapeando o desafio para o catálogo de especialidades…",
];

export const MOCK_TRIAGE_MATCH_STEPS = [
  "Avaliando os squads do catálogo…",
  "Cruzando especialidades com o desafio…",
  "Squad selecionado: {squad}.",
];

export const MOCK_TRIAGE_FINALIZE_STEPS = [
  "Registrando o briefing da tarefa…",
  "Distribuindo o briefing para os experts ativos…",
  "Organizando a fila de entregáveis…",
  "Abrindo o canvas de acompanhamento…",
];

/** Pergunta de validação do entendimento (checkpoint) — {prompt} interpolado. */
export const MOCK_TRIAGE_CHECKPOINT =
  'Pelo que entendi, o desafio é: "{prompt}". Posso seguir com essa leitura para selecionar o squad?';

/* ── Oferta proativa do orquestrador no estado idle (mock de contexto:
      autonomia cresce com confiança — oferta, nunca execução) ── */

export const MOCK_SUGGESTION: HubSuggestion = {
  squadId: "squad-innovation-v3",
  message:
    "A ideação de retornáveis deste espaço parou no setup. Quer que a Inovação revise o ideário antes de continuar?",
};
