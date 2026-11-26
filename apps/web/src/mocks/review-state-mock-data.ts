// @mock — remove when real API is connected
/**
 * Seed inicial do ReviewContext.
 *
 * Simula o estado do briefing **após** o usuário ter percorrido a jornada:
 *   /personas/briefing
 *     → BriefingStep (Nome + Perfil + Participantes via textarea livre)
 *     → AttributesStep (atributos do grupo)
 *     → /personas/selection
 *
 * Convenção: 1 grupo ativo por ReviewState. O `name` do projeto espelha o
 * `label` do grupo, o que faz com que apareçam consistentes em três lugares:
 *   • AppLayout (cabeçalho — antes "Pesquisa sem título")
 *   • Card do grupo em /personas (MOCK_PERSONA_GROUPS)
 *   • GroupHeader em /personas/briefing
 *
 * Os atributos foram engenheirados reversamente a partir das 20 personas
 * reais do grupo "Ouvintes Mundo Livre" (IDs 301–320).
 */
import type { ReviewState } from "@/providers/ReviewContext";
import { MOCK_OUVINTES_BLOCKS } from "./ouvintes-questionnaire-mock-data";

const GROUP_LABEL = "Ouvintes Mundo Livre";

export const MOCK_REVIEW_STATE: ReviewState = {
  name: GROUP_LABEL,
  audience: "b2c",
  descricao:
    "Curitibanos que sintonizam a Mundo Livre FM no cotidiano — no carro, no consultório, no trabalho ou em casa. Perfis diversos (C2–A, 22–55 anos) unidos pelo vínculo afetivo com a emissora, pela identificação com o repertório alternativo e pelo apreço à locução próxima e curadoria musical da rádio.",
  objetivos: [
    "1) Entender o que faz essas pessoas escolherem a Mundo Livre em vez de outras emissoras.",
    "2) Mapear momentos, contextos e dispositivos em que a escuta é mais frequente.",
    "3) Identificar os elementos de curadoria e locução que sustentam o vínculo afetivo.",
    "4) Subsidiar decisões de grade, pauta e posicionamento frente à concorrência.",
  ].join("\n"),
  contextFileNames: [
    "brief-mundo-livre-q2-2026.pdf",
    "painel-audiencia-curitiba.xlsx",
  ],
  participantes: 12,
  groups: [
    {
      id: "ouvintes-mundo-livre",
      label: GROUP_LABEL,
      description:
        "Curitibanos que sintonizam a Mundo Livre FM no cotidiano — no carro, no consultório, no trabalho ou em casa. Perfis diversos (C2–A, 22–55 anos) unidos pelo vínculo afetivo com a emissora, pela identificação com o repertório alternativo e pelo apreço à locução próxima e curadoria musical da rádio.",
      attributes: [
        // Demográficos — lista completa do schema da etapa 1.
        { label: "Faixa etária", value: "22–55 anos" },
        { label: "Gênero", value: "Feminino, Masculino" },
        { label: "Geração", value: "Geração X, Millennial, Geração Z" },
        { label: "Classe social", value: "C2, C1, B2, B1, A" },
        { label: "Renda familiar", value: "R$ 3.600 a R$ 28.000" },
        { label: "Região", value: "Curitiba, PR" },
        { label: "Bairros", value: "Batel, Portão, Juvevê, Centro, Água Verde, Mercês, Cabral, Bigorrilho" },
        { label: "Escolaridade", value: "Ensino Médio completo, Superior incompleto/completo, Pós-graduação" },
        { label: "Estado civil", value: "Solteiro(a), Casado(a), União estável, Divorciado(a)" },
        { label: "Presença de filhos", value: "Sim (55%), Não (45%)" },
        // Comportamentais (5)
        { label: "Estilo de decisão", value: "Maximizador (62%), Satisfeito (38%)" },
        { label: "Tolerância a risco", value: "Baixa – Alta" },
        { label: "Racionalidade", value: "Misto, Intuitivo, Racional" },
        { label: "Abertura a novidade", value: "Alta, Média, Baixa" },
        { label: "Impulsividade", value: "Moderada, Alta, Baixa" },
      ],
      questions: [
        "O que te fez escolher a Mundo Livre em vez de outras emissoras?",
        "Em que momentos do dia você sintoniza a rádio — e em qual dispositivo?",
        "Quais elementos da curadoria e da locução mais te prendem?",
        "Como você descreveria o vínculo que sente com a Mundo Livre?",
      ],
    },
  ],
  questionnaireBlocks: MOCK_OUVINTES_BLOCKS,
  phase: "personas",
};
