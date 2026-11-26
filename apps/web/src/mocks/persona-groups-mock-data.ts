// @mock — remove when real API is connected
/**
 * Grupos de personas sintéticas exibidos em /personas.
 *
 * Simulam o resultado da jornada:
 *   /personas/briefing (BriefingStep → AttributesStep) → /personas/selection
 *
 * Cada item representa um grupo "salvo" no ReviewContext e populado com as
 * personas geradas (referenciadas via persona_ids → MOCK_USERS).
 */
import type { PersonaGroup } from "@/features/synthetic-users/types";

const now = new Date();
const run1 = new Date(now.getTime() - 30 * 60 * 1000).toISOString(); // 30min ago — ouvintes-mundo-livre (primeiro da lista)
const runDonos = new Date(now.getTime() - 60 * 60 * 1000).toISOString(); // 1h ago — donos-veiculos-vibra
const runMec = new Date(now.getTime() - 90 * 60 * 1000).toISOString(); // 1h30 ago — mecanicos-vibra
const run2 = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString(); // 2h ago — nao-ouvintes
const run3 = new Date(now.getTime() - 26 * 60 * 60 * 1000).toISOString(); // 26h ago — nao-ouvem-radio

// IDs das personas do grupo "Não ouvintes Mundo Livre"
// (definidas em personas-nao-ouvintes-mock-data.ts)
const NAO_OUVINTES_MUNDO_LIVRE_IDS = Array.from({ length: 8 }, (_, i) => String(101 + i));

// IDs das personas do grupo "Não ouvem rádio"
// (definidas em personas-nao-ouvem-radio-mock-data.ts)
const NAO_OUVEM_RADIO_IDS = Array.from({ length: 6 }, (_, i) => String(201 + i));

// IDs das personas do grupo "Ouvintes Mundo Livre"
// (definidas em personas-ouvintes-mundo-livre-mock-data.ts)
const OUVINTES_MUNDO_LIVRE_IDS = Array.from({ length: 10 }, (_, i) => String(301 + i));

// IDs das personas do grupo "Mecânicos e prestadores de serviço - Vibra"
// (definidas em personas-mecanicos-vibra-mock-data.ts)
const MECANICOS_VIBRA_IDS = Array.from({ length: 6 }, (_, i) => String(401 + i));

// IDs das personas do grupo "Pessoas donas de veículos - Vibra"
// (definidas em personas-donos-veiculos-vibra-mock-data.ts)
const DONOS_VEICULOS_VIBRA_IDS = Array.from({ length: 4 }, (_, i) => String(501 + i));

export const MOCK_PERSONA_GROUPS: PersonaGroup[] = [
  {
    id: "ouvintes-mundo-livre",
    label: "Ouvintes Mundo Livre",
    tags: ["Mundo Livre"],
    description:
      "Curitibanos que sintonizam a Mundo Livre FM no cotidiano — no carro, no consultório, no trabalho ou em casa. Perfis diversos (C2–A, 22–55 anos) unidos pelo vínculo afetivo com a emissora, pela identificação com o repertório alternativo e pelo apreço à locução próxima e curadoria musical da rádio.",
    participantes: 20,
    persona_ids: OUVINTES_MUNDO_LIVRE_IDS,
    sample_count: OUVINTES_MUNDO_LIVRE_IDS.length,
    generated_at: run1,
    created_at: run1,
    briefing: {
      name: "Mundo Livre FM — Ouvintes fiéis (Curitiba)",
      objetivos:
        "Entender por que essas pessoas sintonizam a Mundo Livre no dia a dia, quais momentos de escuta mais as conectam à rádio e que elementos (curadoria, locução, identidade cultural) sustentam o vínculo. Subsidiar decisões de grade, pauta e posicionamento frente à concorrência.",
      contextFileNames: [
        "brief-mundo-livre-q2-2026.pdf",
        "painel-audiencia-curitiba.xlsx",
      ],
    },
    attributes: [
      // Demográficos — lista completa do schema da etapa 1 (1.gerar-briefing.md),
      // sem teto de 5. Comportamentais mantêm a regra de 5 espectros.
      { id: "idade", label: "Faixa etária", value: "22–55 anos", type: "range", category: "demographic", source: "schema" },
      { id: "sexo", label: "Gênero", value: "Feminino, Masculino", type: "list", category: "demographic", source: "schema" },
      { id: "geracao", label: "Geração", value: "Geração X, Millennial, Geração Z", type: "list", category: "demographic", source: "ai" },
      { id: "classe", label: "Classe social", value: "C2, C1, B2, B1, A", type: "list", category: "demographic", source: "schema" },
      { id: "renda", label: "Renda familiar", value: "R$ 3.600 a R$ 28.000", type: "range", category: "demographic", source: "schema" },
      { id: "cidade", label: "Região", value: "Curitiba, PR", type: "freetext", category: "demographic", source: "schema" },
      { id: "bairro", label: "Bairros", value: "Batel, Portão, Juvevê, Centro, Água Verde, Mercês, Cabral, Bigorrilho e demais regionais", type: "freetext", category: "demographic", source: "ai" },
      { id: "escolaridade", label: "Escolaridade", value: "Ensino Médio Completo, Superior Incompleto/Completo, Pós-graduação", type: "list", category: "demographic", source: "schema" },
      { id: "estado-civil", label: "Estado civil", value: "Solteiro(a), Casado(a), União estável, Divorciado(a), Separada", type: "list", category: "demographic", source: "schema" },
      { id: "filhos", label: "Presença de filhos", value: "Sim (55%), Não (45%)", type: "list", category: "demographic", source: "ai" },
      // Comportamentais (5)
      { id: "decisao", label: "Estilo de decisão", value: "Maximizador (62%), Satisfeito (38%)", type: "list", category: "behavioral", source: "schema" },
      { id: "risco", label: "Tolerância a risco", value: "Baixa – Alta", type: "range", category: "behavioral", source: "schema" },
      { id: "racionalidade", label: "Racionalidade", value: "Misto (50%), Intuitivo (30%), Racional (20%)", type: "list", category: "behavioral", source: "ai" },
      { id: "abertura", label: "Abertura a novidade", value: "Alta (52%), Média (38%), Baixa (10%)", type: "list", category: "behavioral", source: "ai" },
      { id: "impulsividade", label: "Impulsividade", value: "Moderada (55%), Alta (25%), Baixa (20%)", type: "list", category: "behavioral", source: "ai" },
    ],
  },
  {
    id: "donos-veiculos-vibra",
    label: "Pessoas donas de veículos",
    tags: ["Vibra"],
    description:
      "Proprietários de veículos em diferentes regiões do Brasil (C1–A, 29–63 anos) com trajetórias e relações distintas com o carro — do técnico que depende do veículo no trabalho ao produtor rural, passando por professora universitária e aposentado. Unidos pela relação cotidiana com abastecimento, manutenção e escolha de postos/marcas na ponta do consumidor.",
    participantes: 4,
    persona_ids: DONOS_VEICULOS_VIBRA_IDS,
    sample_count: DONOS_VEICULOS_VIBRA_IDS.length,
    generated_at: runDonos,
    created_at: runDonos,
    briefing: {
      name: "Vibra — Donos de veículos (consumidor final)",
      objetivos:
        "Entender a jornada de abastecimento e manutenção do veículo na visão do dono: critérios de escolha de posto, percepção de qualidade do combustível, papel do programa de fidelidade e oportunidades de serviço agregado. Mapear momentos de decisão para direcionar comunicação e ofertas da Vibra.",
      contextFileNames: [
        "brief-vibra-consumidor-final.pdf",
        "panel-proprietarios-regioes.xlsx",
      ],
    },
    attributes: [
      // Demográficos — lista completa do schema da etapa 1.
      { id: "idade", label: "Faixa etária", value: "29–63 anos", type: "range", category: "demographic", source: "schema" },
      { id: "sexo", label: "Gênero", value: "Masculino, Feminino", type: "list", category: "demographic", source: "schema" },
      { id: "geracao", label: "Geração", value: "Millennial, Geração X, Baby Boomer", type: "list", category: "demographic", source: "ai" },
      { id: "classe", label: "Classe social", value: "C1, B1, A", type: "list", category: "demographic", source: "schema" },
      { id: "renda", label: "Renda familiar", value: "R$ 5.600 a R$ 21.000", type: "range", category: "demographic", source: "schema" },
      { id: "regiao", label: "Região", value: "Manaus/AM, Ribeirão Preto/SP, João Pessoa/PB, Natal/RN", type: "freetext", category: "demographic", source: "schema" },
      { id: "escolaridade", label: "Escolaridade", value: "Ensino Técnico Completo, Superior Completo, Mestrado Completo", type: "list", category: "demographic", source: "schema" },
      { id: "estado-civil", label: "Estado civil", value: "Solteiro(a), Casado(a)", type: "list", category: "demographic", source: "schema" },
      { id: "filhos", label: "Presença de filhos", value: "Com filhos (60%), Sem filhos (40%)", type: "list", category: "demographic", source: "ai" },
      // Comportamentais (5) — alinhado com o output da etapa 1 para "Proprietários de veículos"
      { id: "relacao-manutencao", label: "Relação com manutenção", value: "Delega totalmente, Faz o mínimo obrigatório, Adia até o carro quebrar, Resolve via smartphone", type: "list", category: "behavioral", source: "ai" },
      { id: "motivadores", label: "Motivadores de decisão", value: "Maximização do tempo livre, Eliminação de deslocamento, Confiança na marca, Facilidade de agendamento", type: "list", category: "behavioral", source: "ai" },
      { id: "adocao-tecnologica", label: "Adoção tecnológica", value: "Pioneiro em apps de serviço, Adepto da conveniência digital, Digitalizado por falta de tempo", type: "list", category: "behavioral", source: "ai" },
      { id: "estilo-vida", label: "Estilo de vida", value: "Workaholic com agenda lotada, Mãe/pai com rotina exaustiva, Buscador de conforto premium", type: "list", category: "behavioral", source: "ai" },
      { id: "decisao", label: "Estilo de decisão", value: "Maximizador (55%), Satisfeito (45%)", type: "list", category: "behavioral", source: "schema" },
    ],
  },
  {
    id: "mecanicos-vibra",
    label: "Mecânicos e prestadores de serviço",
    tags: ["Vibra"],
    description:
      "Profissionais de oficina e autopeças em diferentes regiões do Brasil (B2–B1, 27–55 anos) que lidam no dia a dia com revisão, manutenção, diagnóstico e atendimento ao motorista. Representam a ponta operacional da cadeia automotiva — de mecânicos e lanterneiros a vendedores e atendentes de autopeças — com postura prática, técnica e orientada a resultado.",
    participantes: 6,
    persona_ids: MECANICOS_VIBRA_IDS,
    sample_count: MECANICOS_VIBRA_IDS.length,
    generated_at: runMec,
    created_at: runMec,
    briefing: {
      name: "Vibra — Prestadores de serviço automotivo",
      objetivos:
        "Entender o cotidiano, as dores e os critérios de decisão de mecânicos, lanterneiros e atendentes de autopeças ao recomendar marcas e produtos Vibra. Mapear oportunidades de relacionamento, materiais de apoio e incentivos para a ponta técnica da cadeia.",
      contextFileNames: [
        "brief-vibra-auto-resolve.pdf",
        "mapa-oficinas-regioes.xlsx",
      ],
    },
    attributes: [
      // Demográficos — lista completa do schema da etapa 1.
      { id: "idade", label: "Faixa etária", value: "27–55 anos", type: "range", category: "demographic", source: "schema" },
      { id: "sexo", label: "Gênero", value: "Masculino, Feminino", type: "list", category: "demographic", source: "schema" },
      { id: "geracao", label: "Geração", value: "Geração X, Millennial, Boomer", type: "list", category: "demographic", source: "ai" },
      { id: "classe", label: "Classe social", value: "B2, B1", type: "list", category: "demographic", source: "schema" },
      { id: "renda", label: "Renda familiar", value: "R$ 6.200 a R$ 10.100", type: "range", category: "demographic", source: "schema" },
      { id: "regiao", label: "Região", value: "Brasília/DF, Aracaju/SE, Cuiabá/MT, Campo Grande/MS, Goiânia/GO, Florianópolis/SC", type: "freetext", category: "demographic", source: "schema" },
      { id: "escolaridade", label: "Escolaridade", value: "Ensino Médio, Curso Técnico, Superior Incompleto/Completo", type: "list", category: "demographic", source: "schema" },
      { id: "estado-civil", label: "Estado civil", value: "Casado(a), União estável, Divorciado(a)", type: "list", category: "demographic", source: "schema" },
      { id: "filhos", label: "Presença de filhos", value: "Com filhos (70%), Sem filhos (30%)", type: "list", category: "demographic", source: "ai" },
      // Comportamentais (5)
      { id: "decisao", label: "Estilo de decisão", value: "Maximizador (72%), Satisfeito (28%)", type: "list", category: "behavioral", source: "schema" },
      { id: "racionalidade", label: "Racionalidade", value: "Racional (70%), Misto (25%), Intuitivo (5%)", type: "list", category: "behavioral", source: "ai" },
      { id: "atualizacao-tecnica", label: "Atualização técnica", value: "Contínua (58%), Pontual (32%), Rara (10%)", type: "list", category: "behavioral", source: "ai" },
      { id: "orientacao-resultado", label: "Orientação a resultado", value: "Alta, Média, Baixa", type: "list", category: "behavioral", source: "ai" },
      { id: "comunicacao", label: "Estilo de comunicação", value: "Prático, técnico, objetivo", type: "list", category: "behavioral", source: "ai" },
      // Profissional (B2B) — +4 atributos da etapa 1.gerar-briefing.md
      { id: "setor-atividade", label: "Setor de atividade", value: "Manutenção veicular, Autopeças, Funilaria", type: "list", category: "b2b", source: "schema" },
      { id: "porte-empresa", label: "Porte da empresa", value: "Pequena (60%), Média (35%), Microempreendedor (5%)", type: "list", category: "b2b", source: "schema" },
      { id: "cargo", label: "Cargo", value: "Mecânico, Atendente técnico, Supervisor de unidade, Especialista sênior", type: "list", category: "b2b", source: "schema" },
      { id: "autoridade-decisao", label: "Autoridade de decisão", value: "Influenciador, Decisor, Recomendador", type: "list", category: "b2b", source: "schema" },
    ],
  },
  {
    id: "nao-ouvintes-mundo-livre",
    label: "Não ouvintes Mundo Livre",
    description:
      "Curitibanos que consomem rádio no dia a dia (no carro, no trabalho ou em casa) mas não sintonizam a Mundo Livre FM. Perfis diversos (C1–B2, 20–65 anos) unidos pela rejeição ou indiferença à emissora por conta de repertório, estilo de locução ou horário.",
    participantes: 19,
    persona_ids: NAO_OUVINTES_MUNDO_LIVRE_IDS,
    sample_count: NAO_OUVINTES_MUNDO_LIVRE_IDS.length,
    generated_at: run2,
    created_at: run2,
  },
  {
    id: "nao-ouvem-radio",
    label: "Não ouvem rádio",
    description:
      "Curitibanos que não têm o hábito de ouvir rádio no dia a dia. Descobrem música por streaming, redes sociais e indicações digitais. Perfis diversos (D–B1, 19–52 anos) unidos pela ausência do vínculo com a mídia radiofônica tradicional.",
    participantes: 6,
    persona_ids: NAO_OUVEM_RADIO_IDS,
    sample_count: NAO_OUVEM_RADIO_IDS.length,
    generated_at: run3,
    created_at: run3,
  },
];
