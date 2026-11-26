// @mock — remove when real API is connected
/**
 * Questionário em blocos para a pesquisa "Lubrax+ Auto Resolve — Donos de veículos".
 * Base: documento "Ideias para validação.docx" — vertente B2C (cliente final).
 * Objetivo: validar o Problem-Solution Fit de um hub de produtos e serviços
 * automotivos (Lubrax+ Auto Resolve) para proprietários de veículo.
 */
import { withScope, type QuestionnaireBlock } from "./ouvintes-questionnaire-mock-data";

export const MOCK_DONOS_VEICULOS_VIBRA_OBJETIVO =
  "Validar o Problem-Solution Fit do Lubrax+ Auto Resolve (hub de produtos e serviços automotivos) junto a proprietários de veículos. Entender a jornada de manutenção, o papel do posto Petrobras no cotidiano e a receptividade a serviços agregados (marketplace, busca de oficina de confiança, hub condomínio).";

export const MOCK_DONOS_VEICULOS_VIBRA_BLOCKS: QuestionnaireBlock[] = withScope("donos-veiculos-vibra", [
  {
    id: "problem-solution-fit",
    label: "Problem-Solution Fit",
    questions: [
      "Conte um pouco sobre a sua relação com o seu carro no dia a dia. Para que ele é mais usado — trabalho, rotina familiar, lazer?",
      "Quando foi a última vez que você precisou resolver algo no carro (manutenção, revisão, troca de peça, reparo)? Como foi essa experiência do início ao fim?",
      "Quais são as principais dores que você enfrenta hoje para manter o carro rodando (tempo, preço, confiança no serviço, logística, imprevistos)?",
      "Como você decide hoje onde levar o carro (indicação, proximidade, confiança, preço, marca)? O que pesa mais na escolha?",
      "Existe algum momento em que você adia uma manutenção por falta de tempo, dinheiro ou confiança no serviço? Em que situação isso acontece?",
    ],
  },
  {
    id: "utilidade",
    label: "Utilidade",
    questions: [
      "Se existisse um serviço, dentro do app do posto Petrobras, que te ajudasse a encontrar oficinas de confiança perto de você, isso faria sentido na sua rotina? Por quê?",
      "Você imagina usar um marketplace automotivo (pneus, óleo, filtros, acessórios) dentro desse mesmo app? Em que situação usaria, em que situação não usaria?",
      "Pense em um \"hub condomínio\" que leve serviços automotivos até o seu prédio (lavagem, polimento, troca de óleo agendada). Isso resolveria algo real para você ou seria supérfluo?",
      "Que tipo de serviço agregado você sentiria mais falta hoje — diagnóstico rápido, agendamento digital, comparador de preço, garantia estendida, socorro mecânico?",
    ],
  },
  {
    id: "intencao",
    label: "Intenção de uso",
    questions: [
      "Se esse serviço estivesse disponível amanhã no app que você já usa para abastecer, você experimentaria? O que te faria abrir o app uma primeira vez?",
      "Quais seriam suas expectativas na primeira experiência (preço, tempo, qualidade, atendimento)? O que precisaria acontecer para você voltar a usar?",
      "Em uma rotina corrida, o que seria \"conveniência suficiente\" para você trocar o jeito atual de resolver o carro por um serviço novo?",
      "O que te faria desistir na primeira tentativa (cadastro longo, preço ruim, falta de oficina perto, desconfiança da marca parceira)?",
    ],
  },
  {
    id: "valor",
    label: "Percepção de valor",
    questions: [
      "O que você considera um preço justo para uma revisão preventiva completa hoje? E para uma troca de óleo premium com filtro?",
      "Como o programa de fidelidade Petrobras Premmia influencia sua escolha de posto? E influenciaria também sua escolha de oficina, se estivesse integrado?",
      "Você pagaria um pouco mais para ter a garantia de um serviço \"chancelado\" pela Petrobras/Lubrax+? Quanto a mais faria sentido?",
      "O que, para você, seria um \"custo escondido\" inaceitável nesse tipo de serviço (taxa de deslocamento, taxa de agendamento, diferença entre orçamento e valor final)?",
    ],
  },
  {
    id: "adicionais",
    label: "Adicionais e comunicação",
    questions: [
      "Como você gostaria de ser avisado sobre a manutenção do carro — push do app, e-mail, WhatsApp, SMS? Com que frequência?",
      "Você confiaria em um diagnóstico feito remotamente (por foto, vídeo ou leitura OBD) antes de levar o carro à oficina? Em que condições?",
      "Se pudesse mudar uma única coisa na forma como resolve o carro hoje, o que seria? Por quê?",
      "Tem mais alguma coisa que você gostaria de compartilhar sobre a sua relação com o carro, com postos de combustível ou com oficinas?",
    ],
  },
]);
