/**
 * Objetivos de pesquisa sugeridos no perfil demo-febraban.
 *
 * Espelha `features/home/challenge-suggestions.ts`, mas para o outro ponto da
 * jornada: lá o texto vira o desafio que abre uma sessão de squad; aqui vira o
 * campo **Objetivo** de um grupo de personas no wizard `/quali/setup`. O gesto é
 * o mesmo — tirar o apresentador do demo da folha em branco — e por isso o card
 * é o mesmo componente (`SuggestionCard`).
 *
 * ⚠ Diferente dos desafios da home, este texto NÃO passa por triagem nenhuma:
 * ele é gravado no objetivo do grupo e segue para a geração do questionário.
 * Editá-lo muda o que o motor de pesquisa recebe.
 *
 * Cada item é dado — acrescentar uma sugestão é editar esta lista, não o
 * componente. A ORDEM daqui é a ordem exibida.
 */

export interface ObjectiveSuggestion {
  /** Título curto do card — sentence case, sem ponto final. */
  title: string;
  /** O que se quer testar. Abre o card, em peso normal. */
  context: string;
  /** O que a pesquisa precisa descobrir. Fecha o card, em negrito. */
  question: string;
}

/**
 * Texto integral do objetivo — o que vai para o campo Objetivo.
 *
 * O card quebra o texto em dois pedaços só para dar peso ao fecho; o campo
 * recebe o parágrafo inteiro. Vive aqui, e não duplicado como um terceiro
 * campo, para não existir versão de texto que envelhece sozinha.
 */
export function objectivePrompt(s: Pick<ObjectiveSuggestion, "context" | "question">): string {
  return `${s.context} ${s.question}`;
}

export const OBJECTIVE_SUGGESTIONS: ObjectiveSuggestion[] = [
  {
    title: "Oferta de crédito personalizada",
    context:
      "Testar a proposta de valor de uma oferta de crédito personalizada, gerada automaticamente a partir dos dados que o cliente já compartilha via Open Finance.",
    question:
      "O objetivo é entender se o cliente perceberia valor real em receber uma condição de crédito sob medida logo após autorizar o compartilhamento de dados e mapear as principais objeções antes de decidir migrar ou portar o crédito.",
  },
  {
    title: "Seguro contextual",
    context:
      "Testar a proposta de valor de um seguro oferecido no exato momento de uma transação bancária (por exemplo, ao contratar um empréstimo ou fazer uma compra maior), sem precisar buscar isso separadamente.",
    question:
      "O objetivo é entender a percepção de utilidade e confiança nessa oferta contextual, e medir a intenção de contratação comparada à forma como o cliente contrata seguro hoje.",
  },
];
