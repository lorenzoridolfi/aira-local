// @mock — remove when real API is connected
/**
 * Resultados da síntese da "Pesquisa Lubrax+ Auto Resolve — Mecânicos e
 * prestadores de serviço". 5 blocos em linha com o questionário
 * (mecanicos-vibra-questionnaire-mock-data):
 *   Rotina operacional · Recomendação de marca e produto · Dores da ponta técnica
 *   Lubrax+ Auto Resolve · Incentivo e fidelização
 *
 * Citações referenciam as personas do grupo "Mecânicos e prestadores de serviço - Vibra"
 * (ids 401–406 em MOCK_PERSONAS_MECANICOS_VIBRA) via persona_id.
 */
import type { EntrevistaResultado } from "@/features/users/types";
import { MOCK_MECANICOS_VIBRA_BLOCKS } from "./mecanicos-vibra-questionnaire-mock-data";

const BLOCO_PERGUNTAS_MECANICOS = MOCK_MECANICOS_VIBRA_BLOCKS.flatMap((b) =>
  b.questions.map((q) => ({ bloco: b.label, pergunta: q }))
);

function buildRespostasMecanicos(respostas: string[]) {
  if (respostas.length !== BLOCO_PERGUNTAS_MECANICOS.length) {
    console.warn(
      `[entrevista-mecanicos-vibra] esperadas ${BLOCO_PERGUNTAS_MECANICOS.length} respostas, recebidas ${respostas.length}`
    );
  }
  return BLOCO_PERGUNTAS_MECANICOS.map((bp, i) => ({ ...bp, resposta: respostas[i] ?? "" }));
}

const RESPOSTAS_P401 = buildRespostasMecanicos([
  "Meu dia é um funil. Entra carro das 8 às 10, e o resto do expediente é fechar orçamento. Se eu parar pra pesquisar spec, perco o cliente.",
  "Pastilha, disco e fluido de freio são 60% do que fecho. Carro-chefe do mês foi disco perfurado em SUV de cliente de Brasília.",
  "Informação técnica dispersa. Catálogo por placa resolveria 80% das dúvidas de pastilha que eu tenho por dia.",
  "App de ordem de serviço faz dois anos. Histórico do carro fica no sistema, e isso diminuiu retrabalho bastante.",
  "Peso confiança, giro e margem — nessa ordem. Marca fraca não entra nem com margem boa, porque quem explica retrabalho sou eu.",
  "Lubrax em óleo, Bosch em pastilha, Fras-le em disco. Lubrax porque sai, Bosch porque o cliente pede pelo nome, Fras-le pelo preço-durabilidade.",
  "Lubrax eu indico sem medo. Óleo é dos principais. Só peço pra fábrica não deixar faltar nos picos de mês — aí a gente perde venda na hora.",
  "Aditivo Lubrax+ de radiador. Cliente não sabe que existe, mas quando mostro ele leva. Falta comunicar direto pro dono do carro.",
  "Falta de estoque me faz trocar. Visita técnica e campanha de bônus me fazem voltar. Preço isolado não resolve.",
  "Distribuidor. Prazo de entrega irregular e pouca flexibilidade em promoção. Fábrica pode ajudar cobrando distribuidor nesses pontos.",
  "Grupo de WhatsApp com colegas mecânicos. Catálogo online da fábrica é ruim de buscar — demora demais pro ritmo do balcão.",
  "Cliente com pesquisa pronta eu respeito. Mostro minha opção e o porquê. Se insistir, vendo o que ele pede — não brigo.",
  "Catálogo digital por placa, WhatsApp técnico em horário comercial e calendário de promoção previsível.",
  "Topo fazer parte se me trouxer cliente novo em horário parado. Mas se for me obrigar a ter preço mínimo baixo, aí não — aí eu viro refém.",
  "Volume de horário ocioso, visibilidade regional e pagamento em três dias úteis. E treinamento técnico agregado.",
  "Comissão acima de 8%, avaliação pública sem direito a resposta e cliente que só quer preço baixo.",
  "Vídeo curto, catálogo digital por placa e hotline de WhatsApp com técnico da fábrica.",
  "Tem que conviver bem com distribuidor. Se plataforma passar por cima do representante regional, todo mundo perde.",
  "Participei do programa da Tecfil com cashback — durou uns anos e saí quando mudou regra sem aviso.",
  "Cashback por volume mensal eu uso toda hora. Prêmio de viagem pra um vencedor, eu desconfio. Prefiro R$ 50 recorrentes a sonho distante.",
  "WhatsApp com representante, app próprio pra catálogo e visita trimestral. E-mail não abro.",
  "Presença. Fábrica parceira é a que aparece quando tem problema e volta com solução na semana.",
  "Invistam em catálogo digital por placa e treinamento curto em vídeo. Isso dobra minha recomendação em seis meses.",
]);

const RESPOSTAS_P402 = buildRespostasMecanicos([
  "Lanternagem é diferente. Um carro meu fica três dias em média. Abro 8h, entro em massa, lixa, primer — e o relógio não para.",
  "Reparo estrutural e pintura parcial puxam o mês. Carro-chefe foi traseira amassada de táxi — Aracaju tem muito acidente de baliza.",
  "Espera do cliente e fornecedor de tinta. Se atrasa tinta, meu expediente trava. E cliente quer o carro pra ontem.",
  "Planilha simples no Excel e caderno. Pensei em CRM mas não tenho tempo de parar pra implantar.",
  "Tinta é relação. Confiança na cobertura e no fornecedor. Margem conta, mas qualidade pesa mais — retrabalho em pintura é caro.",
  "Sherwin Williams e PPG em tinta. Lubrax em óleo quando faço mecânica leve. Bosch em elétrica básica.",
  "Lubrax não é o forte do meu setor, mas quando faço revisão agregada, indico sem problema. Marca conhecida ajuda a vender.",
  "Limpa-injetores Lubrax+. Cliente pergunta muito, não sabe o que é. Com explicação de dois minutos, 70% compra.",
  "Cliente hoje chega falando a marca que viu no YouTube. Se eu quero mudar, preciso de argumento técnico claro, não conversa.",
  "Meu maior atrito é com distribuidor, não com fábrica. Chega faltando item, chega com atraso. A fábrica pode ajudar apertando lá em cima.",
  "Fornecedor técnico da tinta — tem consultor que atende no WhatsApp. Pra óleo e filtro, grupo de colegas.",
  "Cliente informado eu gosto. Facilita conversa. O chato é o que ouviu uma coisa errada e acha que é verdade — aí preciso desmontar o mito.",
  "Catálogo digital, visita do representante regular e previsão de promoção com antecedência.",
  "Pra lanternagem, plataforma ajuda se incluir serviço de repintura agendada. Se for só mecânica, não muda meu faturamento.",
  "Volume previsível, treinamento de pintura premium e visibilidade pra quem atende seguro.",
  "Comissão alta e cliente sem perfil (que só quer preço) eu fujo. Burocracia de cadastro também corta o interesse.",
  "Material visual, vídeo técnico curto e visita do representante regional. Hotline é útil pra dúvida grande.",
  "Depende de como entrar. Se plataforma vier com distribuidor, conviverá. Se vier por cima, quebra relação de anos.",
  "Participo do programa do fornecedor de tinta. Bônus por volume funciona — me segura há cinco anos.",
  "Bônus recorrente, treinamento técnico curto e material visual pro cliente enxergar valor. Prêmio único eu ignoro.",
  "WhatsApp do representante, visita presencial e evento regional anual. Grupo de mecânicos é bom se não virar outdoor.",
  "Escuta. Fábrica parceira é a que aceita sugestão da ponta e volta com resposta concreta — não só agradecimento.",
  "Recado pra liderança? Ouçam a ponta. A gente fala com o dono do carro todo dia. Se vocês não falarem com a gente, estão perdendo o mapa.",
]);

const RESPOSTAS_P403 = buildRespostasMecanicos([
  "Balcão abre 7h30. Primeiro cliente chega com carro já na oficina ao lado, precisando de peça na hora. Dia é reação, não planejamento.",
  "Pastilha, pneu, bateria e filtro. Carro-chefe do mês foi bateria — Cuiabá é quente, acaba antes da vida útil nominal.",
  "Estoque e retrabalho. Quando erro equivalência, cliente volta reclamando — e eu perco a indicação do mecânico também.",
  "Troquei caderno por app de ordem de serviço ano passado. Mudou meu negócio — só queria ter feito antes.",
  "Giro primeiro. Se peça não sai, eu não compro de novo. Confiança vem junto — marca que dá defeito eu corto.",
  "Heliar em bateria, Bosch em elétrica, Lubrax em óleo, Tecfil em filtro. Relação de anos com os representantes.",
  "Lubrax aparece bem. Mecânicos daqui indicam muito, cliente vem atrás pedindo. Indico Lubrax+ quando o serviço é premium.",
  "Óleo Lubrax+ sintético de alta quilometragem. Cliente não sabe que existe, mas quando explico e mostro folha técnica, converte.",
  "Falta de estoque e atendimento ruim do representante me fazem trocar. Visita regular e bônus bem calculado me fazem voltar.",
  "Variedade de SKU e previsão de promoção. Quando aparece promoção sem aviso, queima estoque velho que acabei de comprar.",
  "Tenho um técnico da fábrica no WhatsApp pessoal. Mas é exceção — formal mesmo é abrir catálogo PDF.",
  "Cliente informado eu gosto. Adianta conversa. O que me cansa é quem vem com informação errada da internet e não aceita correção.",
  "Catálogo inteligente por placa, calendário de promoção e treinamento técnico em vídeo curto.",
  "Pra autopeças marketplace mexe no jogo. Se eu for oficina credenciada indireta, ganho referência. Se eu ficar de fora, perco cliente pra oficina vizinha.",
  "Volume, visibilidade regional e margem preservada. Treinamento agregado ajuda a fidelizar.",
  "Comissão alta tira o incentivo. E avaliação pública sem direito a resposta é injustiça. Essas duas coisas eu não topo em nenhuma plataforma.",
  "Catálogo digital inteligente e treinamento curto em vídeo. Hotline de WhatsApp ajuda quando aparece dúvida fora de hora.",
  "Pode conviver se for transparente. Se distribuidor não souber do que tá rolando na plataforma, cria conflito.",
  "Participo de dois programas de fornecedor. Continuo naqueles que entregam bônus recorrente — desisto dos que mudam regra sem explicar.",
  "Cashback por volume com gatilho mensal, material técnico pra o balcão e treinamento curto. Prêmio anual eu nem persigo.",
  "WhatsApp é o canal. App próprio pra catálogo. Evento regional anual pra rede. E-mail raramente abro.",
  "Parceria é quando a fábrica investe no meu balcão sem pedir nada em troca no curto prazo. Tipo treinar minha equipe gratuito.",
  "Liderança, olhem pras atendentes de balcão. A gente é quem converte recomendação em venda — e ninguém capacita a gente formalmente.",
]);

const RESPOSTAS_P404 = buildRespostasMecanicos([
  "Setembro a março é maratona. AC quebra, dono desespera. Dia começa com cinco carros parados esperando diagnóstico de vazamento.",
  "Recarga de gás, troca de compressor e limpeza de evaporador. Carro-chefe do mês foi compressor de picape — 8 unidades.",
  "Spec de gás certo por modelo. Carro novo pede R1234yf e muita oficina ainda trabalha com R134a — erro aí é caro.",
  "Caderno físico com ficha por placa. Sei que é ultrapassado mas funciona. App eu uso só pra emissão de nota.",
  "Pra AC a marca muda tudo. Gás errado dá dor de cabeça. Lubrificante de compressor idem. Marca fraca não entra, margem ou não.",
  "DuPont, Honeywell em gás. Lubrax em óleo. Delphi e Denso em compressor. Confiança técnica manda.",
  "Lubrax vejo em óleo de motor e aditivo de radiador. Em AC, não é tão presente. Se tivesse linha premium pra compressor eu testava.",
  "Aditivo Lubrax+ pra junta e vedação. Cliente desconhece, mas mecânico amigo meu indica muito — funciona bem em carro com mais de 100 mil km.",
  "Problema de qualidade num lote me faz trocar. Visita técnica com demonstração me faz voltar — preciso ver a fábrica botar a mão.",
  "Suporte técnico rápido. AC é complexo, mistura elétrica, mecânica e refrigeração. Fabricante que responde em 10 minutos no WhatsApp salva vida.",
  "Grupo de mecânicos especialistas em AC. Consultor da marca quando consigo falar. Catálogo PDF como último recurso.",
  "Cliente de internet em AC é complicado. Muita informação errada. Explico com paciência e uso manômetro pra mostrar a verdade.",
  "Se eu tivesse um WhatsApp de técnico da Lubrax pra tirar dúvida na hora, eu ganhava duas vendas por semana que hoje escapam.",
  "Pode ajudar se direcionar cliente de AC em pico de verão. Fora da temporada, plataforma fica ociosa — meu negócio é sazonal.",
  "Volume em janeiro e fevereiro, visibilidade regional e treinamento de certificação. Quero selo de especialista.",
  "Comissão alta e cliente que chegou pedindo preço baixo — isso é prejuízo garantido. Avaliação pública sem resposta também.",
  "Vídeo curto de dois minutos eu assisto. Treinamento de uma hora em sala, eu nem me inscrevo — não tem fôlego de agenda.",
  "Pode conviver bem. Distribuidor é meu dia a dia de peça; plataforma é porta de cliente novo.",
  "Programa de certificação de ar-condicionado da marca X me segura. Cashback simples me cansa — prefiro reconhecimento técnico.",
  "Certificação + cashback por volume + material técnico. Prêmio eu ignoro, certificado eu uso pra vender mais.",
  "WhatsApp é o principal. App pra catálogo. Visita presencial em pico de temporada pra nivelar protocolo técnico.",
  "Apoio técnico rápido. Parceira é a fábrica que sente a sazonalidade e me liga em setembro pra alinhar campanha.",
  "Criem linha premium Lubrax+ pra AC, com certificação e treinamento continuado. Mercado tá aí, falta quem pegue.",
]);

const RESPOSTAS_P405 = buildRespostasMecanicos([
  "Oficina de bairro, eu e um ajudante. Abro 8h, faço dez carros por dia entre revisão, suspensão e freio. Fecho 18h30, quase sempre no telefone.",
  "Revisão dos 10/20/30 mil km puxa o mês. Carro-chefe foi troca de óleo + filtros combinados em carro popular — volume e giro.",
  "Cliente que não volta pra buscar orçamento. Fica com o carro dois dias, vira estoque parado na oficina.",
  "App de ordem de serviço grátis que achei na Play Store. Simples, atende o que preciso, histórico por placa acessível.",
  "Giro, preço, confiança. Meu cliente é classe C e D, preço conta muito — mas eu não cedo em marca que dá retrabalho.",
  "Lubrax em óleo é campeão aqui. Tecfil em filtro. Cofap em amortecedor. Preços acessíveis e qualidade aceita.",
  "Lubrax é presente no balcão. Lubrax+ eu indico pra cliente que pede premium — que não é a maioria, mas cresce.",
  "Tem produto Lubrax+ que eu sei que é bom, mas o consumidor não conhece. Se tivesse campanha falando direto com ele, minha recomendação fluía melhor.",
  "Falta de estoque no distribuidor me faz trocar. Bônus de volume e representante presente me fazem voltar.",
  "Promoção sem calendário. Quando entra desconto surpresa, fico com estoque comprado mais caro na mão.",
  "Grupo de mecânicos no WhatsApp. Consultor da marca quando tem — nem sempre respondem no dia.",
  "Cliente de YouTube é rotina. Ouço, mostro minha opinião, se ele quer a marca dele, eu compro e cobro instalação. Brigar com cliente informado não paga.",
  "Catálogo digital por placa, campanha de bônus calibrada e material pra o cliente enxergar diferença entre peça premium e básica.",
  "Ajuda se trouxer cliente novo em horário parado. Ter selo Petrobras também ajuda a quem não me conhece a confiar.",
  "Volume, visibilidade e garantia de pagamento rápido. Treinamento técnico agregado pra eu subir nível.",
  "Comissão acima de 10% e controle de preço mínimo agressivo. Sou dono do meu preço, não vou virar funcionário de app.",
  "Catálogo digital, vídeo curto de manutenção e visita do técnico uma vez por semestre pra calibrar oficina.",
  "Plataforma é porta de cliente. Distribuidor é fornecedor de peça. Se respeitarem espaço, convivem bem.",
  "Programa Lubrax eu participo pela margem. Continuo quando o representante aparece. Desisto quando muda regra sem avisar.",
  "Cashback por volume com meta mensal, material visual pro balcão e treinamento em vídeo curto. Prêmio de viagem nunca chegou em mim.",
  "WhatsApp com representante. App pra catálogo. Grupo de mecânicos é bom pra trocar figurinha. Mas se virar só propaganda da fábrica, a gente sai — é certo.",
  "Presença real. Parceira é aquela fábrica cujo representante conheço pelo nome e sabe o que minha oficina vende.",
  "Invistam no mecânico de bairro. Nós somos maioria, e o cliente final confia na nossa indicação antes de qualquer propaganda.",
]);

const RESPOSTAS_P406 = buildRespostasMecanicos([
  "Balcão abre 8h. Primeiro cliente chega com carro no guincho, esperando peça. Dia inteiro é cliente com pressa e pouco tempo de explicar.",
  "Filtro, óleo, pastilha, lâmpada. Carro-chefe do mês foi bateria — Floripa no inverno exige, e muita gente adiou desde o ano passado.",
  "No balcão a dor é estoque. Cliente pergunta, eu tenho 30 segundos pra achar equivalente. Se eu não acho, ele sai e compra online.",
  "Sistema da loja tem cadastro por placa. Útil pra histórico de quem volta — mas cliente de passagem fica de fora.",
  "Confiança primeiro. Eu trabalho há 30 anos, a clientela confia em mim. Marca fraca compromete isso em uma venda só.",
  "Lubrax, Mobil, Total em óleo. Tecfil e Mann em filtro. Bosch em elétrica. É o que confio e o que gira.",
  "Lubrax é marca forte no meu balcão. Lubrax+ indico pra cliente que chegou pesquisado ou que pede premium.",
  "Fluido de freio Lubrax+ DOT4. Cliente só conhece DOT3 — quando explico diferença pra carro mais novo, converte na hora.",
  "Falta de estoque e representante que some me fazem trocar. Cashback bem calculado e treinamento continuado me fazem voltar.",
  "Prazo de distribuidor e previsão de promoção. Não ter aviso antecipado faz eu comprar na hora errada e perder margem.",
  "Catálogo online da marca. Quando não acho, ligo pra representante — que nem sempre atende rápido.",
  "Cliente informado é bom. Adianta conversa. O que me cansa é o 'meu filho disse' sem conhecimento técnico.",
  "Três desejos? Catálogo que eu pesquiso pela placa, vídeo curto pra treinar o balcão e promoção com calendário — sem surpresa que queima estoque velho.",
  "Pra autopeças marketplace afeta indiretamente. Se cliente achar peça mais barata online, eu perco venda. Se eu for credenciada como ponto de retirada, ganho fluxo.",
  "Volume, visibilidade e margem preservada. Tempo de pagamento curto. E treinamento técnico pra equipe do balcão.",
  "Comissão alta, avaliação pública sem resposta e prazo de pagamento longo. Três coisas que matam qualquer plataforma pra mim.",
  "Catálogo inteligente, vídeos curtos pra treinar balcão novo e visita regional. Hotline é útil pra dúvida técnica específica.",
  "Convivência depende de respeito. Se plataforma passar por cima de representante, atrito é certo.",
  "Participo de dois programas de fornecedor. Cashback por volume me segura. Programa de pontos com resgate difícil eu abandono.",
  "Cashback recorrente, material técnico impresso pra balcão e treinamento curto em vídeo. Prêmio pontual não me motiva.",
  "WhatsApp do representante e visita presencial. App próprio se tiver catálogo bom. Evento regional eu vou quando é perto.",
  "Reconhecimento. Parceira é a fábrica que conhece meu nome, sabe o tempo de balcão e trata a atendente como parte do negócio.",
  "Vocês esquecem do balcão. Sem a gente o produto fica na prateleira. Invistam em treinamento pra atendente, não só pra mecânico.",
]);

export const MOCK_RESULTADOS_MECANICOS_VIBRA: EntrevistaResultado = {
  nome: "Lubrax+ Auto Resolve — Mecânicos e prestadores",
  stats: { personas: 6, blocos: 5, perguntas: 23, respostas: 138 },
  sintese_geral: {
    resposta_objetivo:
      "Profissional quer ferramenta que acelere o balcão, não programa de fidelidade. Info técnica rápida destrava adoção.",
    numeros: [
      { valor: "8h–10h", rotulo: "pico diário de atendimento", icone: "clock" },
      { valor: "4 de 6", rotulo: "ainda usam caderno ou planilha", icone: "users" },
      { valor: "R$ 180", rotulo: "margem média por serviço", icone: "currency" },
    ],
    highlights: [
      {
        texto: "Informação dispersa é o maior gargalo — não mão de obra nem preço.",
        bloco_origem: "Rotina operacional",
      },
      {
        texto: "Histórico unificado do veículo reduz retrabalho e ganha confiança do cliente.",
        bloco_origem: "Utilidade",
      },
      {
        texto: "Treinamento de balcão é ponto cego da marca — atendente define a venda.",
        bloco_origem: "Percepção de valor",
      },
      {
        texto: "Compatibilidade e equivalência entre marcas é consulta recorrente no dia.",
        bloco_origem: "Adicionais e comunicação",
      },
    ],
    divergencias: [
      "Oficinas maiores priorizam orquestração de equipe; balcões priorizam estoque e giro; autônomos, logística e pagamento.",
    ],
    citacao_destaque: {
      texto:
        "Vocês esquecem do balcão. Sem a gente o produto fica na prateleira. Invistam em treinamento pra atendente, não só pra mecânico.",
      persona_id: "p-601",
    },
  },
  blocos: [
    {
      titulo: "Rotina operacional",
      subtitulo:
        "Volume alto, tempo curto e cliente \"com pressa\" — informação dispersa é o maior gargalo.",
      texto:
        "As respostas convergem em torno de uma rotina operacional intensa, com atendimento em paralelo a múltiplos veículos, cobrança por prazo e volume, e pouco espaço para parar para pesquisar informação técnica. Em oficinas independentes, o dia começa cedo, tem pico de entrada entre 8h e 10h e fechamento de orçamento concentrado no fim da tarde. Em autopeças, o dia é governado por rotatividade de clientes, reposição de estoque e pressão de metas.\n\nO gargalo mais recorrente não é a mão de obra — é a informação: falta de especificação técnica rápida (viscosidade, compatibilidade, equivalência entre marcas), demora de distribuidor, retrabalho por peça errada e histórico disperso de veículo que volta à oficina. Quem usa CRM ou app de ordem de serviço tem sensação clara de ganho; quem ainda trabalha com caderno/planilha reconhece a limitação mas adia a mudança por falta de tempo de implementar.\n\nAs divergências aparecem mais no porte do negócio: em oficinas maiores, a dor é coordenar equipe e orçamento; em balcão de autopeças, é estoque e giro; entre profissionais autônomos, é logística e pagamento. Carro-chefe do mês quase sempre envolve serviço recorrente (troca de óleo, freios, ar-condicionado no verão).",
      citacoes: [
        {
          texto:
            "Meu dia é um funil. Entra carro das 8 às 10, e o resto do expediente é fechar orçamento. Se eu parar pra pesquisar spec, perco o cliente.",
          persona_id: "p-401",
        },
        {
          texto:
            "No balcão a dor é estoque. Cliente pergunta, eu tenho 30 segundos pra achar equivalente. Se eu não acho, ele sai e compra online.",
          persona_id: "p-406",
        },
        {
          texto:
            "Troquei caderno por app de ordem de serviço ano passado. Mudou meu negócio — só queria ter feito antes.",
          persona_id: "p-403",
        },
      ],
    },
    {
      titulo: "Recomendação de marca e produto",
      subtitulo:
        "Recomendação é equilíbrio entre confiança técnica, giro e margem — Lubrax tem força e espaço para crescer.",
      texto:
        "A recomendação de marca é descrita como equilíbrio entre três fatores: confiança técnica (não quebrar, não dar retrabalho), giro (o cliente aceitar sem explicação longa) e margem para a oficina. Em óleos, Lubrax aparece como marca forte, bem posicionada principalmente em segmentos populares e de frota; em filtros e aditivos, o reconhecimento é menor e a recomendação é mais disputada. Há menção recorrente a produtos Lubrax+ que seriam mais recomendados \"se o cliente conhecesse\" — indicando oportunidade de comunicação pull (branding para o dono do carro) além do tradicional push (material para o balcão).\n\nO que move troca de marca é quase sempre um evento negativo: falta de estoque recorrente, problema de qualidade, atendimento do representante ou diferença de preço que não compensa mais. Já o que faz voltar é tipicamente ação coordenada — campanha pontual, visita técnica, treinamento ou revisão de condição comercial.\n\nInsight relevante: a ponta técnica valoriza muito \"ser ouvida\" pela fábrica. Quando o mecânico sente que sugestão vira ação, a fidelidade à marca sobe acima do efeito puro de preço. E há concordância de que o cliente final hoje chega cada vez mais com marca já em mente — o que reduz o poder de persuasão do balcão, salvo quando há diferencial técnico claro.",
      citacoes: [
        {
          texto:
            "Lubrax eu indico sem medo. Óleo é dos principais. Só peço pra fábrica não deixar faltar nos picos de mês — aí a gente perde venda na hora.",
          persona_id: "p-401",
        },
        {
          texto:
            "Cliente hoje chega falando a marca que viu no YouTube. Se eu quero mudar, preciso de argumento técnico claro, não conversa.",
          persona_id: "p-402",
        },
        {
          texto:
            "Tem produto Lubrax+ que eu sei que é bom, mas o consumidor não conhece. Se tivesse campanha falando direto com ele, minha recomendação fluía melhor.",
          persona_id: "p-405",
        },
      ],
    },
    {
      titulo: "Dores da ponta técnica",
      subtitulo:
        "Falta de suporte técnico rápido e ruído com distribuidor são as dores que mais corroem a relação com a marca.",
      texto:
        "As dores da ponta técnica se concentram em três frentes: relacionamento com distribuidor (prazo de entrega, variedade, flexibilidade em promoção), suporte técnico rápido (dúvida de spec, equivalência, compatibilidade) e gestão do cliente cada vez mais informado. Em todos os perfis há menção de episódios em que uma dúvida técnica não respondida no tempo do atendimento custou a venda — ou pior, gerou uma recomendação mal calibrada que voltou como retrabalho.\n\nO suporte ideal, na visão dos respondentes, combina canal síncrono (WhatsApp com técnico \"de verdade\") e material assíncrono de consulta rápida (catálogo digital com busca por placa, vídeo de 2 minutos, guia visual de spec). Hotline tradicional é visto como burocrática. Visita presencial de representante ainda tem valor simbólico forte — \"a fábrica que aparece\" é percebida como parceira, mesmo quando a venda é pequena.\n\nOs \"três desejos\" mais recorrentes para a Vibra/Lubrax+ foram: catálogo digital inteligente por placa, treinamento curto e contínuo (em vídeo), e um canal direto de suporte técnico por WhatsApp durante horário comercial. Também apareceu desejo de previsibilidade em promoção — evitar descontos \"surpresa\" que desvalorizam estoque recém-comprado.",
      citacoes: [
        {
          texto:
            "Meu maior atrito é com distribuidor, não com fábrica. Chega faltando item, chega com atraso. A fábrica pode ajudar apertando lá em cima.",
          persona_id: "p-402",
        },
        {
          texto:
            "Se eu tivesse um WhatsApp de técnico da Lubrax pra tirar dúvida na hora, eu ganhava duas vendas por semana que hoje escapam.",
          persona_id: "p-404",
        },
        {
          texto:
            "Três desejos? Catálogo que eu pesquiso pela placa, vídeo curto pra treinar o balcão e promoção com calendário — sem surpresa que queima estoque velho.",
          persona_id: "p-406",
        },
      ],
    },
    {
      titulo: "Lubrax+ Auto Resolve",
      subtitulo:
        "Plataforma ajuda se trouxer cliente novo e preservar margem — controle de preço é o deal-breaker.",
      texto:
        "Há forte interesse, com ressalvas claras, em participar de uma plataforma da Lubrax+ que conecte oficinas credenciadas ao dono do carro. O ganho percebido é volume adicional de cliente novo em horários ociosos, visibilidade regional e associação à marca Petrobras/Lubrax+. A condição não-negociável é preservação de margem — ou seja, a plataforma pode ajudar a trazer cliente, mas não pode impor preço mínimo tão agressivo que transforme a parceria em commodity.\n\nOs fatores de aceitação mais citados são: volume previsível, visibilidade na busca, garantia de pagamento em prazo curto, treinamento e diferencial frente a oficinas não credenciadas. Os fatores de rejeição são: comissão percentual alta sobre o serviço, avaliação pública sem direito a resposta, cliente \"sem perfil\" (que só quer o preço) e burocracia para aderir. Há também atenção ao equilíbrio com o distribuidor/representante atual — a expectativa é que a plataforma não cause atrito, e sim conviva.\n\nSobre apoio técnico da fábrica, os formatos mais desejados são vídeos curtos (2–5 minutos), catálogo digital inteligente, hotline técnico via WhatsApp e visita regional trimestral. Treinamento longo em sala é visto como pouco realista para o ritmo da oficina.",
      citacoes: [
        {
          texto:
            "Topo fazer parte se me trouxer cliente novo em horário parado. Mas se for me obrigar a ter preço mínimo baixo, aí não — aí eu viro refém.",
          persona_id: "p-401",
        },
        {
          texto:
            "Comissão alta tira o incentivo. E avaliação pública sem direito a resposta é injustiça. Essas duas coisas eu não topo em nenhuma plataforma.",
          persona_id: "p-403",
        },
        {
          texto:
            "Vídeo curto de dois minutos eu assisto. Treinamento de uma hora em sala, eu nem me inscrevo — não tem fôlego de agenda.",
          persona_id: "p-404",
        },
      ],
    },
    {
      titulo: "Incentivo e fidelização",
      subtitulo:
        "Cashback por volume + treinamento contínuo vencem prêmio pontual — parceria de verdade é ser ouvida.",
      texto:
        "O padrão que emerge é claro: a ponta técnica prefere um programa de fidelidade que combine cashback/bônus por volume com treinamento contínuo e materiais úteis, em vez de prêmios pontuais (viagens, brindes caros) que chegam a poucos e demoram. A lógica é simples: o mecânico e o atendente preferem previsibilidade e retorno recorrente a \"loteria\" concentrada em um ou dois top performers regionais.\n\nA comunicação que realmente abre é WhatsApp, com complemento de app próprio (para catálogo e consulta técnica) e visita regional do representante. E-mail é subutilizado, evento regional é apreciado mas raro, grupo de mecânicos é visto com ressalva (útil para troca técnica, saturado quando vira \"outdoor\"). O que separa uma fábrica \"que só vende\" de uma fábrica \"parceira de verdade\" é, na voz das personas, quatro coisas: presença (representante que aparece), escuta (sugestão que vira ação), apoio técnico (resposta rápida quando dá problema) e reconhecimento (bônus recorrente, não loteria).\n\nO recado direto à liderança da Lubrax+ converge num pedido: trate a oficina como parte do negócio, não como ponto de venda. Investir no balcão, no mecânico e no atendente é investir em recomendação orgânica — que, segundo as personas, ainda é o principal motor de decisão do consumidor final, mesmo na era digital.",
      citacoes: [
        {
          texto:
            "Cashback por volume mensal eu uso toda hora. Prêmio de viagem pra um vencedor, eu desconfio. Prefiro R$ 50 recorrentes a sonho distante.",
          persona_id: "p-401",
        },
        {
          texto:
            "Grupo de mecânicos é bom pra trocar figurinha. Mas se virar só propaganda da fábrica, a gente sai — é certo.",
          persona_id: "p-405",
        },
        {
          texto:
            "Recado pra liderança? Ouçam a ponta. A gente fala com o dono do carro todo dia. Se vocês não falarem com a gente, estão perdendo o mapa.",
          persona_id: "p-402",
        },
      ],
    },
  ],
  // Compat — espelha blocos[].texto
  sintese: {
    "Rotina operacional": "",
    "Recomendação de marca e produto": "",
    "Dores da ponta técnica": "",
    "Lubrax+ Auto Resolve": "",
    "Incentivo e fidelização": "",
  },
  sintese_perguntas: [
    {
      bloco: "Rotina operacional",
      pergunta: "Conta como é um dia comum na oficina (ou no balcão) pra você — do abrir até o fechar?",
      sintese:
        "As respostas descrevem rotinas compartimentadas em janelas curtas: entrada de carros pela manhã, orçamento e execução no meio do dia, fechamento e ordem de serviço à tarde. O ritmo é dominado por cliente sem horário marcado, o que torna parada para consulta técnica ou busca de spec um custo direto. Lanternagem e pintura operam em ciclo maior (3 dias/carro), mas a pressão de prazo é equivalente.",
    },
    {
      bloco: "Rotina operacional",
      pergunta: "Quais são os serviços/produtos que mais saem no seu dia a dia? Qual é o carro-chefe do mês?",
      sintese:
        "O mix é altamente especializado por oficina: freio (pastilha/disco/fluido), reparo estrutural e pintura, mecânica leve e elétrica básica, autopeças de giro alto. O carro-chefe varia por região e perfil — SUV em Brasília, táxi em Aracaju, frota urbana nas capitais —, mas todos citam produtos de reposição frequente como base do faturamento mensal.",
    },
    {
      bloco: "Rotina operacional",
      pergunta: "O que mais trava a rotina — falta de peça, espera do cliente, orçamento que não fecha, retrabalho, informação técnica?",
      sintese:
        "Convergência forte em duas travas: espera por peça/insumo do distribuidor e informação técnica dispersa. O distribuidor é citado como ponto de atrito maior do que a fábrica — entregas irregulares e pouca flexibilidade em promoção travam o expediente. Catálogo técnico por placa é apontado como solução que resolveria grande parte das consultas diárias.",
    },
    {
      bloco: "Rotina operacional",
      pergunta: "Como você acompanha o histórico de um cliente ou de um veículo que volta para a oficina? (caderno, planilha, CRM, app de ordem de serviço).",
      sintese:
        "Adoção desigual de ferramentas digitais. Perfis mais estruturados (mecânicos de grandes oficinas) usam app de ordem de serviço há anos e relatam queda de retrabalho; perfis menores (lanternagem independente, balcão de autopeças) ainda operam em planilha e caderno, alegando falta de tempo para implantar sistema. Em todos os casos, histórico fragmentado é visto como oportunidade — não como problema urgente.",
    },
    {
      bloco: "Recomendação de marca e produto",
      pergunta: "Quando um cliente chega com o carro, como você decide qual marca de óleo/filtro/aditivo vai recomendar? O que pesa — preço, giro, margem, confiança?",
      sintese:
        "Hierarquia convergente nos perfis mecânicos: confiança, giro e margem — nessa ordem. Marca fraca não entra nem com margem boa, porque quem explica retrabalho para o cliente é o próprio mecânico. No perfil de lanternagem, qualidade de cobertura pesa mais que margem, pois retrabalho em pintura é caro. Preço raramente é o fator decisivo.",
    },
    {
      bloco: "Recomendação de marca e produto",
      pergunta: "Quais marcas você costuma recomendar hoje para troca de óleo, filtros e aditivos? Por quê?",
      sintese:
        "Lubrax aparece de forma consistente em óleo lubrificante. Em freio, Bosch e Fras-le dividem preferência por motivo duplo: pedido espontâneo do cliente (Bosch é 'conhecida pelo nome') e relação preço-durabilidade (Fras-le). Em tinta/pintura, Sherwin Williams e PPG dominam. Escolha é racional e vinculada à categoria — nenhum perfil é 'monomarca'.",
    },
    {
      bloco: "Recomendação de marca e produto",
      pergunta: "Como a Lubrax aparece hoje no seu dia a dia? Em que situações você indica um produto Lubrax+?",
      sintese:
        "Lubrax é indicada sem hesitação, principalmente em óleo, onde é percebida como marca de confiança. O pedido recorrente à fábrica é de estabilidade no fornecimento nos picos de mês — falta de estoque é o principal motivo de troca momentânea para concorrente. Perfil de lanternagem usa Lubrax de forma mais lateral (apenas em revisão agregada).",
    },
    {
      bloco: "Recomendação de marca e produto",
      pergunta: "Existe algum produto Lubrax+ que você sente que é subutilizado — ou que o cliente desconhece e poderia pedir mais se soubesse?",
      sintese:
        "Aparecem espontaneamente aditivo de radiador e limpa-injetores como produtos subutilizados. A barreira é de comunicação ao consumidor final, não de preço — quando o mecânico explica em dois minutos, a conversão à venda é alta (60–70%). Oportunidade clara de comunicar diretamente ao dono do carro, desafogando o balcão desse papel.",
    },
    {
      bloco: "Recomendação de marca e produto",
      pergunta: "O que te faria trocar a marca que você recomenda hoje por outra? O que te faria voltar?",
      sintese:
        "Gatilhos de troca são operacionais, não comerciais: falta de estoque e entrega atrasada do distribuidor. Gatilhos de retorno são relacionais: visita técnica do representante e campanha de bônus previsível. Preço isolado quase não aparece como motivador de migração — é a experiência de relacionamento com a cadeia de fornecimento que define a fidelidade.",
    },
    {
      bloco: "Dores da ponta técnica",
      pergunta: "O que mais atrapalha no relacionamento com distribuidor/fabricante hoje (prazo, variedade, pós-venda, suporte técnico, preço, promoção)?",
      sintese:
        "Distribuidor concentra as queixas — prazo irregular, pouca flexibilidade em promoção, falta de item no pico. Fábrica aparece como elo mais estável, com expectativa de 'cobrar' o distribuidor em nome da ponta. Suporte técnico rápido e calendário de promoção previsível são os pedidos mais recorrentes.",
    },
    {
      bloco: "Dores da ponta técnica",
      pergunta: "Quando aparece uma dúvida técnica (especificação, viscosidade, compatibilidade), onde você busca resposta? Quem te ajuda nesse momento?",
      sintese:
        "Grupo de WhatsApp com colegas mecânicos é o canal técnico de fato — por velocidade e confiança par-a-par. Catálogo digital da fábrica é citado como ruim de buscar (não tem filtro por placa, demora demais para o ritmo do balcão). Perfis de tinta têm consultor dedicado no WhatsApp do fornecedor — modelo é referência implícita do que poderia existir na Lubrax+.",
    },
    {
      bloco: "Dores da ponta técnica",
      pergunta: "Como você lida com o cliente que chega com pesquisa pronta de internet — às vezes cobrando marca, às vezes cobrando preço?",
      sintese:
        "Respeito à pesquisa do cliente é a postura dominante, com nuance: cliente informado é bem-vindo, cliente mal-informado (ouviu algo errado no YouTube) vira trabalho extra — precisa desmontar o mito antes de recomendar. Venda sob pressão, quando cliente insiste em marca específica, é atendida sem briga. Não há postura defensiva — há desejo de argumento técnico claro para mudar opinião.",
    },
    {
      bloco: "Dores da ponta técnica",
      pergunta: "Quais seriam os \"três desejos\" que você pediria para um fornecedor como a Vibra/Lubrax+ hoje?",
      sintese:
        "Três desejos convergem: catálogo digital por placa, WhatsApp técnico em horário comercial e calendário de promoção previsível com antecedência. Material visual/vídeo curto para explicar ao cliente aparece como quarto desejo frequente. Nenhum desejo é sobre preço — são todos sobre informação, suporte e previsibilidade.",
    },
    {
      bloco: "Lubrax+ Auto Resolve",
      pergunta: "Se existisse uma plataforma da Lubrax+ que conectasse oficinas credenciadas ao dono do carro (marketplace + agendamento + garantia), isso ajudaria ou atrapalharia o seu trabalho? Por quê?",
      sintese:
        "Aceitação condicional: ajuda se trouxer cliente novo em horário parado, atrapalha se vier com preço mínimo imposto. O risco maior apontado é virar refém de precificação da plataforma. Perfil de lanternagem é mais cético — só faz sentido se incluir serviço de repintura agendada, senão não muda faturamento.",
    },
    {
      bloco: "Lubrax+ Auto Resolve",
      pergunta: "Em um marketplace assim, o que te faria aceitar ser uma oficina parceira (volume de cliente, preço mínimo garantido, visibilidade, treinamento, exclusividade de marca)?",
      sintese:
        "Gatilhos de aceite convergem em três: volume em horário ocioso, visibilidade regional e pagamento rápido (até três dias úteis). Treinamento técnico agregado é citado como 'quarto elemento' que fecha o pacote. Exclusividade de marca não é prioridade — parceria vista como aditivo ao negócio atual, não substituição.",
    },
    {
      bloco: "Lubrax+ Auto Resolve",
      pergunta: "O que te faria rejeitar a parceria (comissão alta, controle do preço, avaliação pública, cliente sem perfil, burocracia)?",
      sintese:
        "Deal-breakers convergem em comissão acima de 8%, avaliação pública sem direito a resposta, cliente com perfil só de preço e burocracia de cadastro. A aversão à avaliação pública sem resposta é forte — lida como exposição desproporcional. Controle de preço mínimo imposto pela plataforma também é recusado com frequência.",
    },
    {
      bloco: "Lubrax+ Auto Resolve",
      pergunta: "Que tipo de apoio técnico da fábrica seria útil no dia a dia — materiais de treinamento, vídeo curto, hotline, visita de técnico, catálogo digital?",
      sintese:
        "Quatro formatos apareceram como prioritários: vídeo curto (1–3 min), catálogo digital por placa, hotline de WhatsApp com técnico da fábrica e visita do representante regional. Material visual para explicar ao cliente final é pedido recorrente. Evento regional é apreciado como reforço, mas não como canal principal.",
    },
    {
      bloco: "Lubrax+ Auto Resolve",
      pergunta: "Como você imagina que esse tipo de plataforma conviveria com o seu relacionamento atual com distribuidores e representantes?",
      sintese:
        "Mensagem forte e unânime: plataforma tem que conviver com o distribuidor, não passar por cima dele. Se a plataforma 'vier por cima' do representante regional, a relação de anos se quebra e todo mundo perde. Modelo cooperativo (distribuidor + plataforma) é o único que sobrevive na visão da ponta.",
    },
    {
      bloco: "Incentivo e fidelização",
      pergunta: "Quais programas de pontos, bônus ou incentivo você participa hoje? O que te faz continuar ou desistir deles?",
      sintese:
        "Maioria já participou de algum programa (Tecfil, fornecedor de tinta, autopeças). O que mantém engajamento é regra estável e bônus recorrente; o que gera saída é mudança de regra sem aviso e prêmio único/concentrado em top performer. Participação é operacional — programa é ferramenta de trabalho, não 'extra'.",
    },
    {
      bloco: "Incentivo e fidelização",
      pergunta: "Como um programa de fidelidade da Lubrax+ deveria funcionar para fazer sentido no seu negócio (cashback, bônus por volume, treinamento, materiais, prêmios)?",
      sintese:
        "Preferência convergente por cashback/bônus por volume mensal, com previsibilidade, em detrimento de prêmio pontual (viagem, brinde caro). 'R$ 50 recorrentes' é explicitamente preferido a 'sonho distante'. Treinamento técnico curto e material visual para cliente são citados como complementos — aumentam valor percebido do programa.",
    },
    {
      bloco: "Incentivo e fidelização",
      pergunta: "Que tipo de comunicação da fábrica você abriria de fato (WhatsApp, app próprio, visita presencial, e-mail, grupo de mecânicos, evento regional)?",
      sintese:
        "WhatsApp com representante é o canal primário — aberto por todos. App próprio tem valor como catálogo/consulta técnica. Visita regional é bem recebida. E-mail é sub-utilizado ('não abro'). Grupo de mecânicos é útil para troca técnica, mas vira ruído se transformado em vitrine da fábrica.",
    },
    {
      bloco: "Incentivo e fidelização",
      pergunta: "O que, na sua visão, separa uma fábrica que \"só vende\" de uma fábrica que \"é parceira\" da oficina?",
      sintese:
        "Quatro atributos foram mencionados repetidamente: presença (representante que aparece), escuta (sugestão da ponta que vira ação), apoio técnico (resposta rápida quando dá problema) e reconhecimento (bônus recorrente, não loteria). Fábrica 'só vende' é a que some após a entrega; fábrica 'parceira' é a que volta com solução na semana seguinte.",
    },
    {
      bloco: "Incentivo e fidelização",
      pergunta: "Se você pudesse mandar um recado direto para a liderança da Lubrax+ sobre como apoiar melhor a ponta técnica, o que diria?",
      sintese:
        "Convergência num pedido: tratem a oficina como parte do negócio, não como ponto de venda. Investir no balcão, no mecânico e no atendente é investir em recomendação orgânica, que continua sendo o principal motor de decisão do consumidor final. O recado é afetivo e político ao mesmo tempo — parceria de verdade começa por ser ouvida.",
    },
  ],
  personas: [
    {
      persona_id: "p-401",
      nome: "Diego Fernandes Cavalcante",
      info: { genero: "Masculino", idade: 38, ocupacao: "Mecânico de freios", cidade: "Brasília, DF" },
      respostas: [],
    },
    {
      persona_id: "p-402",
      nome: "Edivaldo Santos Costa",
      info: { genero: "Masculino", idade: 47, ocupacao: "Lanterneiro", cidade: "Aracaju, SE" },
      respostas: [],
    },
    {
      persona_id: "p-403",
      nome: "Patrícia Helena Barbosa",
      info: { genero: "Feminino", idade: 35, ocupacao: "Vendedora técnica de autopeças", cidade: "Cuiabá, MT" },
      respostas: [],
    },
    {
      persona_id: "p-404",
      nome: "Sérgio Roberto de Lima",
      info: { genero: "Masculino", idade: 42, ocupacao: "Mecânico de ar-condicionado automotivo", cidade: "Campo Grande, MS" },
      respostas: [],
    },
    {
      persona_id: "p-405",
      nome: "Gustavo Henrique Pires",
      info: { genero: "Masculino", idade: 31, ocupacao: "Mecânico automotivo", cidade: "Goiânia, GO" },
      respostas: [],
    },
    {
      persona_id: "p-406",
      nome: "Neusa Terezinha Becker",
      info: { genero: "Feminino", idade: 54, ocupacao: "Atendente de autopeças", cidade: "Florianópolis, SC" },
      respostas: [],
    },
  ],
};

// Mantém a chave `sintese` sincronizada com `blocos[].texto` (compat legada).
MOCK_RESULTADOS_MECANICOS_VIBRA.blocos.forEach((b) => {
  MOCK_RESULTADOS_MECANICOS_VIBRA.sintese[b.titulo] = b.texto;
});

// Injeta respostas in-character por persona_id.
const RESPOSTAS_POR_PERSONA_MECANICOS: Record<string, ReturnType<typeof buildRespostasMecanicos>> = {
  "p-401": RESPOSTAS_P401,
  "p-402": RESPOSTAS_P402,
  "p-403": RESPOSTAS_P403,
  "p-404": RESPOSTAS_P404,
  "p-405": RESPOSTAS_P405,
  "p-406": RESPOSTAS_P406,
};
MOCK_RESULTADOS_MECANICOS_VIBRA.personas.forEach((p) => {
  p.respostas = RESPOSTAS_POR_PERSONA_MECANICOS[p.persona_id] ?? [];
});
