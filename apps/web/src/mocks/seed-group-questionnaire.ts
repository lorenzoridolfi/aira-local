// @mock — gera 3 blocos iniciais para um grupo a partir do objetivo do usuário.
// Substitui a resolução por clusterId que vigorava antes do wizard multi-grupo.
// No MVP os blocos são placeholders coerentes com o fluxo "objetivo → perguntas";
// a versão real virá de um LLM quando a API estiver conectada.
import type { QuestionnaireBlock } from "./ouvintes-questionnaire-mock-data";

/** Objetivo do usuário reduzido a uma frase; sem objetivo, cai no texto padrão. */
function resumirObjetivo(trimmed: string, groupLabel: string): string {
  if (!trimmed) return `entender o comportamento de ${groupLabel.toLowerCase()}`;
  if (trimmed.length > 120) return `${trimmed.slice(0, 120).trim()}…`;
  return trimmed;
}

export function seedGroupQuestionnaire(
  groupId: string,
  groupLabel: string,
  objetivo: string,
): QuestionnaireBlock[] {
  const summary = resumirObjetivo(objetivo.trim(), groupLabel);

  return [
    {
      id: `${groupId}-contexto`,
      label: "Contexto e rotina",
      scope: groupId,
      questions: [
        `Conte um pouco sobre a sua rotina e como você se identifica com o perfil de ${groupLabel}.`,
        `Quais são os principais momentos do seu dia a dia relacionados ao objetivo da pesquisa?`,
        `Como você descreveria o seu contexto atual em relação ao tema que vamos explorar?`,
      ],
    },
    {
      id: `${groupId}-aprofundamento`,
      label: "Aprofundamento",
      scope: groupId,
      questions: [
        `Considerando o objetivo "${summary}", o que mais pesa na sua experiência hoje?`,
        "Quais dificuldades ou barreiras você já enfrentou nesse cenário?",
        "O que te motiva a seguir adiante quando aparece algum obstáculo?",
        "Já teve alguma experiência marcante que vale a pena compartilhar?",
      ],
    },
    {
      id: `${groupId}-oportunidades`,
      label: "Oportunidades",
      scope: groupId,
      questions: [
        "Se você pudesse mudar uma coisa nesse processo, o que seria?",
        "Que tipo de solução ou apoio faria diferença na sua rotina?",
        "Tem algo que você gostaria de comentar e que a gente não perguntou?",
      ],
    },
  ];
}
