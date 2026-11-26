// @mock — remove when real API is connected
/**
 * Questionário em blocos para a pesquisa "Lubrax+ Auto Resolve — Mecânicos e
 * prestadores de serviço". Base: documento "Ideias para validação.docx" —
 * vertente B2B (ponta técnica da cadeia automotiva).
 */
import { withScope, type QuestionnaireBlock } from "./ouvintes-questionnaire-mock-data";

export const MOCK_MECANICOS_VIBRA_OBJETIVO =
  "Validar o Problem-Solution Fit do Lubrax+ Auto Resolve junto à ponta operacional da cadeia automotiva (mecânicos, lanterneiros, atendentes de autopeças). Entender critérios de recomendação de marca, dores de rotina, papel do cliente final na decisão e oportunidades de apoio técnico, relacionamento e incentivo à recomendação de produtos Lubrax+.";

export const MOCK_MECANICOS_VIBRA_BLOCKS: QuestionnaireBlock[] = withScope("mecanicos-vibra", [
  {
    id: "rotina-operacional",
    label: "Rotina operacional",
    questions: [
      "Conta como é um dia comum na oficina (ou no balcão) pra você — do abrir até o fechar?",
      "Quais são os serviços/produtos que mais saem no seu dia a dia? Qual é o carro-chefe do mês?",
      "O que mais trava a rotina — falta de peça, espera do cliente, orçamento que não fecha, retrabalho, informação técnica?",
      "Como você acompanha o histórico de um cliente ou de um veículo que volta para a oficina? (caderno, planilha, CRM, app de ordem de serviço).",
    ],
  },
  {
    id: "recomendacao-marca",
    label: "Recomendação de marca e produto",
    questions: [
      "Quando um cliente chega com o carro, como você decide qual marca de óleo/filtro/aditivo vai recomendar? O que pesa — preço, giro, margem, confiança?",
      "Quais marcas você costuma recomendar hoje para troca de óleo, filtros e aditivos? Por quê?",
      "Como a Lubrax aparece hoje no seu dia a dia? Em que situações você indica um produto Lubrax+?",
      "Existe algum produto Lubrax+ que você sente que é subutilizado — ou que o cliente desconhece e poderia pedir mais se soubesse?",
      "O que te faria trocar a marca que você recomenda hoje por outra? O que te faria voltar?",
    ],
  },
  {
    id: "dores-ponta-tecnica",
    label: "Dores da ponta técnica",
    questions: [
      "O que mais atrapalha no relacionamento com distribuidor/fabricante hoje (prazo, variedade, pós-venda, suporte técnico, preço, promoção)?",
      "Quando aparece uma dúvida técnica (especificação, viscosidade, compatibilidade), onde você busca resposta? Quem te ajuda nesse momento?",
      "Como você lida com o cliente que chega com pesquisa pronta de internet — às vezes cobrando marca, às vezes cobrando preço?",
      "Quais seriam os \"três desejos\" que você pediria para um fornecedor como a Vibra/Lubrax+ hoje?",
    ],
  },
  {
    id: "auto-resolve",
    label: "Lubrax+ Auto Resolve",
    questions: [
      "Se existisse uma plataforma da Lubrax+ que conectasse oficinas credenciadas ao dono do carro (marketplace + agendamento + garantia), isso ajudaria ou atrapalharia o seu trabalho? Por quê?",
      "Em um marketplace assim, o que te faria aceitar ser uma oficina parceira (volume de cliente, preço mínimo garantido, visibilidade, treinamento, exclusividade de marca)?",
      "O que te faria rejeitar a parceria (comissão alta, controle do preço, avaliação pública, cliente sem perfil, burocracia)?",
      "Que tipo de apoio técnico da fábrica seria útil no dia a dia — materiais de treinamento, vídeo curto, hotline, visita de técnico, catálogo digital?",
      "Como você imagina que esse tipo de plataforma conviveria com o seu relacionamento atual com distribuidores e representantes?",
    ],
  },
  {
    id: "incentivo-fidelizacao",
    label: "Incentivo e fidelização",
    questions: [
      "Quais programas de pontos, bônus ou incentivo você participa hoje? O que te faz continuar ou desistir deles?",
      "Como um programa de fidelidade da Lubrax+ deveria funcionar para fazer sentido no seu negócio (cashback, bônus por volume, treinamento, materiais, prêmios)?",
      "Que tipo de comunicação da fábrica você abriria de fato (WhatsApp, app próprio, visita presencial, e-mail, grupo de mecânicos, evento regional)?",
      "O que, na sua visão, separa uma fábrica que \"só vende\" de uma fábrica que \"é parceira\" da oficina?",
      "Se você pudesse mandar um recado direto para a liderança da Lubrax+ sobre como apoiar melhor a ponta técnica, o que diria?",
    ],
  },
]);
