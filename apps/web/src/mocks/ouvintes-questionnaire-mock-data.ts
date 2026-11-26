// @mock — remove when real API is connected
/**
 * Questionário em blocos para a pesquisa "Entrevista com Ouvintes".
 * Cada bloco vira uma tab na aba "Questionário" de /audience.
 */

export interface QuestionnaireBlock {
  id: string;
  label: string;
  questions: string[];
  /**
   * "global" = bloco compartilhado por todos os grupos da review.
   * groupId  = bloco específico daquele grupo (ex.: "ouvintes-mundo-livre").
   */
  scope: "global" | string;
}

export const MOCK_OUVINTES_OBJETIVO =
  "Aprofundar o conhecimento sobre pessoas que escutam a rádio Mundo Livre FM, demais rádios de Curitiba e região, e plataformas contemporâneas de conteúdo, a partir da identificação de suas particularidades (contexto, barreiras, motivações) de consumo sobre os veículos de estudo. Comportamentos → direcionamentos estratégicos para rádio.";

export function withScope(
  scope: "global" | string,
  blocks: Omit<QuestionnaireBlock, "scope">[],
): QuestionnaireBlock[] {
  return blocks.map((b) => ({ ...b, scope }));
}

export const MOCK_OUVINTES_BLOCKS: QuestionnaireBlock[] = withScope("ouvintes-mundo-livre", [
  {
    id: "empatizacao",
    label: "Empatização",
    questions: [
      "Profissão?",
      "Você poderia descrever um pouco como é a sua rotina, do acordar até o dormir?",
      "O que você faz no tempo livre (hábitos/hobbies)? O que te inspira? (Ex.: shows, ir ao parque, encontrar amigos, ouvir uma música divertida, comer em um restaurante diferente).",
    ],
  },
  {
    id: "entretenimento-radio",
    label: "Entretenimento via rádio",
    questions: [
      "Antes de começar, você comentou que escuta [rádios informadas no formulário], confirma? Geralmente é você quem decide ouvir, ou escuta de forma passiva (ex.: Uber, carona com alguém)?",
      "Em que momentos do dia você costuma escutar rádio (manhã, tarde, noite)? Onde geralmente escuta (carro, computador, app)? (Ex.: levar filhos à escola, deslocamento ao trabalho, em casa lavando louça, lavando roupa, trabalhando).",
      "O que te motiva a escutar rádio hoje? (Ex.: notícias, músicas, entretenimento dos programas, locução, promoções, sorteios, entrevistas, conteúdos gerais, podcasts).",
      "O que te faz “sair da rádio” — seja para sintonizar em outra rádio/plataforma ou para desligar? E o que faz ficar ouvindo a mesma rádio por mais tempo? (Ex.: programação, propaganda, estilo musical, locução, falatório, notícia, tema específico).",
      "O que você mais gosta da experiência de ouvir rádio? Qual sentimento a rádio te transmite?",
      "Você já tomou alguma decisão influenciado pela rádio (mudança de hábitos, compra etc.)? Como foi essa experiência?",
      "Se você pudesse estimar quanto tempo do seu dia passa escutando rádio, quanto seria? (15 minutos, 30 minutos, 1 hora).",
      "Você já teve uma experiência marcante com alguma rádio? Com qual rádio foi? (Ex.: participação em promoção, na programação, alguma ação que realizou). Se sim, conte a história.",
      "Qual é a sua relação de interação com a rádio (como, por onde, por quê)?",
      "Quero saber um pouco da sua relação com o rádio — no passado, hoje e no futuro. Descreva brevemente (como um tweet):\n• A minha relação com a rádio ERA…\n• A minha relação com a rádio É…\n• A minha relação com a rádio SERÁ…",
    ],
  },
  {
    id: "transformacao-digital",
    label: "Transformação digital",
    questions: [
      "Quando você não está escutando rádio, por onde consome conteúdos em áudio? (mencionar a resposta do formulário).",
      "Em que momentos do dia você costuma acessar esses canais?",
      "O que te motiva (gosta) a se conectar com esses canais em vez de escutar rádio?",
      "O que te faria sair da plataforma (não gosta) e voltar para o rádio?",
      "Você já tomou alguma decisão influenciado pelas plataformas digitais (mudança de hábitos, compra etc.)? Como foi essa experiência?",
      "Quais são os tipos de conteúdo que você consome nessas plataformas?",
      "O que você acha sobre a presença digital das rádios (mídias sociais, streaming etc.) hoje? Já acessou/acessa/segue alguma delas? Por quê?",
    ],
  },
  {
    id: "relacao-musica",
    label: "Relação com a música",
    questions: [
      "O que a música representa para você? Que memórias ela te traz?",
      "Quais são seus gêneros musicais preferidos? Por onde você geralmente escuta?",
      "O que te faz escutar música? (Ex.: concentração nos estudos/trabalho, treinar, viajar, companhia).",
    ],
  },
  {
    id: "mundo-livre-fm",
    label: "Mundo Livre FM",
    questions: [
      "Há quanto tempo você escuta a Mundo Livre? O que ela representa para você (relação com a rádio)?",
      "Em que momentos você escuta Mundo Livre FM? Quais são as motivações para sintonizar nela?",
      "O que te faz “sair/migrar” do Mundo Livre (não tolera) — seja para outra rádio/plataforma ou para desligar? E o que te faz ficar ouvindo ela por mais tempo (gosta)? (Ex.: programação, propaganda, estilo musical, locução, falatório, notícia, tema específico).",
      "O que você AMA que toque na Mundo Livre e o que você não tolera (música)?",
      "Quais temas você gostaria de ouvir mais na Mundo Livre? (Ex.: economia, política, educação, causas ambientais/sociais, cultura local, gastronomia).",
      "O que você acha da presença digital da Mundo Livre FM?",
      "Quais outras rádios você escuta? Por quê?",
      "[Se ouve 89FM] Para você, qual a principal diferença entre a Mundo Livre e a 89FM?",
    ],
  },
  {
    id: "jogo-palavras",
    label: "Jogo de palavras",
    questions: [
      "O rádio era…",
      "O rádio hoje é…",
      "O rádio deveria ser…",
      "O rádio não pode ser…",
      "A Mundo Livre era…",
      "A Mundo Livre é…",
      "A Mundo Livre deveria ser…",
      "A Mundo Livre não pode ser…",
    ],
  },
]);
