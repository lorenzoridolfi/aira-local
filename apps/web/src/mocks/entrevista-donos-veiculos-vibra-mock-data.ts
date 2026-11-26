// @mock — remove when real API is connected
/**
 * Resultados da síntese da "Pesquisa Lubrax+ Auto Resolve — Donos de veículos".
 * 5 blocos em linha com o questionário (donos-veiculos-vibra-questionnaire-mock-data):
 *   Problem-Solution Fit · Utilidade · Intenção de uso · Percepção de valor · Adicionais e comunicação
 *
 * Citações referenciam as personas do grupo "Pessoas donas de veículos - Vibra"
 * (ids 501–504 em MOCK_PERSONAS_DONOS_VEICULOS_VIBRA) via persona_id.
 */
import type { EntrevistaResultado } from "@/features/users/types";
import { MOCK_DONOS_VEICULOS_VIBRA_BLOCKS } from "./donos-veiculos-vibra-questionnaire-mock-data";

// Flatten bloco+pergunta em ordem canônica do questionário.
const BLOCO_PERGUNTAS_DONOS = MOCK_DONOS_VEICULOS_VIBRA_BLOCKS.flatMap((b) =>
  b.questions.map((q) => ({ bloco: b.label, pergunta: q }))
);

function buildRespostasDonos(respostas: string[]) {
  if (respostas.length !== BLOCO_PERGUNTAS_DONOS.length) {
    console.warn(
      `[entrevista-donos-veiculos-vibra] esperadas ${BLOCO_PERGUNTAS_DONOS.length} respostas, recebidas ${respostas.length}`
    );
  }
  return BLOCO_PERGUNTAS_DONOS.map((bp, i) => ({ ...bp, resposta: respostas[i] ?? "" }));
}

// Respostas in-character para cada persona (21 respostas posicionalmente alinhadas).
const RESPOSTAS_P501 = buildRespostasDonos([
  "Meu carro é ferramenta. Saio de Manaus pra cliente no interior, atendo cinco ou seis serviços por dia, sem ele eu paro.",
  "Troquei a correia semana passada. Mecânico conhecido, mas levou três dias porque peça veio de Belém. Me custou dois atendimentos.",
  "Confiança e logística. Manaus tem oficina boa, mas depende de peça que vem de fora — e aí o prazo escorrega.",
  "Indicação de colega primeiro. Depois olho avaliação no Google. Preço entra só se tiver dois candidatos empatados.",
  "Adio revisão preventiva quando tá corrido. Nunca adio barulho novo — prefiro parar logo que empurrar e pagar dobrado.",
  "Encontrar oficina boa perto, dentro do app que eu já uso pra abastecer? Isso sim me economiza tempo. Hoje eu gasto meia manhã pedindo indicação no grupo de WhatsApp.",
  "Uso muito. Filtro de ar, óleo, eu compro online já há tempo. Se Petrobras tiver preço competitivo, migro.",
  "Aqui em Manaus prédio alto tem muito. Lavagem agendada faz sentido, troca de óleo eu prefiro oficina mesmo.",
  "Agendamento com diagnóstico prévio. Eu quero chegar e o serviço já estar mapeado, sem ficar meia hora explicando.",
  "Se abrir o app, mostrar a oficina mais próxima e já trazer o orçamento fechado, eu vou. Mas se pedir cadastro novo depois do Premmia, eu desisto.",
  "Preço dentro do orçamento fechado, tempo respeitado, atendimento direto. Se entregar isso, eu volto.",
  "Abrir o app, ver preço, agendar, pagar e receber nota digital. Isso é conveniência suficiente pra mim.",
  "Cadastro novo depois do Premmia me tira — repetir dado já informado é desrespeito. E oficina longe na primeira busca também.",
  "Revisão boa aqui é R$ 400 a 600 em oficina independente. Troca de óleo premium com filtro, uns R$ 300 a 350.",
  "Se eu puder usar meus pontos Premmia na troca de óleo, já vale. Acumulo ponto há três anos e quase nunca gasto.",
  "Pago 10% a mais sem chorar se tiver garantia de seis meses e histórico digital. 15% só se for concessionária.",
  "Taxa de deslocamento não avisada antes. Orçamento que cresce no fim do serviço. Isso mata a relação.",
  "WhatsApp é o canal. E-mail eu nem abro mais. Aviso no app só se for coisa importante, senão vira ruído.",
  "Confio pra pré-diagnóstico. Foto e vídeo já ajudam a oficina estimar. Decisão final tem que ser presencial.",
  "Histórico unificado. Saber tudo que foi feito no carro em qualquer oficina, num só lugar.",
  "Faltam oficinas que atendam à noite ou sábado à tarde. Quem trabalha em campo não consegue parar no horário comercial.",
]);

const RESPOSTAS_P502 = buildRespostasDonos([
  "Picape aqui é extensão do trabalho. Uso pra rodar fazenda, ir no silo, buscar insumo — 200 km por dia é rotina.",
  "Troca de correia em março. Mecânico novo não passou segurança e adiei duas semanas — quase me deu dor de cabeça, aprendi.",
  "Confiança e parada. Picape parada é frete travado. Preço só pesa se a oficina é nova — com a de confiança, pago sem discutir.",
  "Oficina de confiança há 12 anos. Concessionária só no que é garantia. Preço não define, prazo define.",
  "Picape aqui é extensão do trabalho. Adiei uma troca de correia porque o mecânico novo não me passou segurança. Quase me deu dor de cabeça, aprendi.",
  "Em Ribeirão tem oficina boa, mas na estrada pra Franca eu fico na mão. App com rede chancelada resolveria rota.",
  "Pneu eu compro online há anos. Se a Petrobras entrar com preço competitivo e entregar num parceiro perto, eu migro na hora.",
  "Aqui eu moro em casa, não resolve. Pra cidade vertical faz sentido, no interior não.",
  "Garantia estendida. Preciso saber que se der defeito em 30 dias, eu volto sem pagar de novo.",
  "Se for integrado ao Premmia já testo. O que me move é praticidade — abrir e achar oficina mais próxima com preço fechado.",
  "Orçamento fechado antes, sem surpresa. Se crescer R$ 50 no fim, perdeu cliente e perdeu indicação.",
  "Pra trocar meu mecânico atual, precisa entregar mesma qualidade, prazo e preço. Conveniência sozinha não me tira da relação.",
  "Oficina parceira desconhecida na minha cidade. Se aparecer nome que nunca ouvi, fico desconfiado.",
  "Revisão aqui cai entre R$ 500 e 800 por ser picape. Óleo premium com filtro, R$ 350 a 450.",
  "Eu pago 10% a mais sem chorar se tiver garantia de seis meses e histórico digital. Hoje perco horas atrás da nota da última revisão.",
  "Pago 10% a mais por selo Petrobras. Mais que isso, preciso ver garantia explícita e atendimento resolvido.",
  "Taxa extra no fim. E peça genérica entregue como original — isso é golpe, não custo.",
  "WhatsApp sempre. E-mail é pra contador. SMS é excesso, para de mandar.",
  "Mandar um vídeo do ruído antes de ir na oficina pouparia muita viagem. Mas diagnóstico final tem que ser no carro, sem enrolar o cliente.",
  "Transparência de peça. Código, marca, procedência, garantia — tudo na nota.",
  "Pra quem mora fora de capital, a cadeia Vibra é o que segura. Não abandonem o interior em favor de capital só.",
]);

const RESPOSTAS_P503 = buildRespostasDonos([
  "Uso o carro pra UFPB, consultoria e levar os filhos. Três ou quatro viagens curtas por dia, cidade congestionada.",
  "Troquei pastilha de freio em janeiro. Concessionária atendeu rápido mas cobrou 70% a mais do que a oficina do meu bairro.",
  "Minha maior dor é não saber se o preço está justo. Eu comparo três orçamentos antes de decidir — e mesmo assim fico na dúvida.",
  "Indicação de colega, preferencialmente mulher. Preço conta, mas transparência pesa mais. Não volto em quem me fez sentir boba.",
  "Adiei alinhamento três meses porque o orçamento não cabia. Só resolvi quando o pneu começou a desgastar irregular.",
  "Faz muito sentido. Se eu puder filtrar oficinas com política de transparência e atendimento respeitoso, melhor ainda.",
  "Pra mim não resolve. Eu não tenho repertório técnico pra escolher filtro sozinha — prefiro que a oficina decida.",
  "Hub condomínio faz sentido pra mim. Aqui no prédio a gente já tem chaveiro, estética. Lavagem agendada com selo Petrobras eu assinaria.",
  "Comparador de preço transparente. Quero ver o que três oficinas cobram antes de sair de casa.",
  "O gatilho pra eu testar seria um imprevisto — um barulho no carro, um pneu. Aí sim eu abriria o app sem pensar. Curiosidade pura não me tira do sofá.",
  "Previsibilidade. Preço fechado, prazo respeitado, e opção de pagar parcelado no app.",
  "Agendar e pagar sem ligar pra ninguém. Hoje eu gasto 40 minutos no telefone pra fechar um serviço.",
  "Se a primeira oficina apresentada for desconhecida na cidade. Aqui em João Pessoa, nome importa.",
  "Revisão preventiva uns R$ 350 a 500. Óleo premium com filtro, R$ 250 a 320. Acima disso eu peço segundo orçamento.",
  "Abasteço no Petrobras pelo Premmia. Se virasse serviço, teria peso real — acumulo e nunca gasto.",
  "5% a mais eu pago sem pensar. 15% só se for revisão crítica, com garantia longa e histórico digital.",
  "Taxa extra no fim me tira do sério. Orçamento é orçamento. Se subir, perdeu o cliente — e perdeu a indicação também.",
  "WhatsApp, uma vez por mês. Mais que isso vira ruído e eu silencio o contato.",
  "Confiaria pra triagem, não pra decisão final. Diagnóstico por foto facilita, mas não substitui.",
  "Transparência total. Mostrar peça antiga, peça nova, explicar porque precisou trocar. Sem tecniquês.",
  "Falta oficina que respeita mulher. Entram no carro e já assumem que não entendo nada — isso quebra a relação.",
]);

const RESPOSTAS_P504 = buildRespostasDonos([
  "Uso o carro pra levar minha esposa ao médico, ir na feira e visitar os netos no fim de semana. Pouca quilometragem, mas diária.",
  "Revisão dos 80 mil em agosto. Concessionária cobrou R$ 1.100. Achei caro, mas fui por garantia.",
  "Confiança. Na minha idade eu não quero ficar na mão na estrada. Dinheiro eu tenho, o que não tenho é paciência pra oficina ruim.",
  "Mesma oficina há 20 anos, o dono é conhecido meu. Se ele aposenta, eu entro em pânico.",
  "Não adio. Parada imprevista com a esposa no carro é o que eu mais evito — isso vale qualquer orçamento.",
  "Faz sentido, desde que tenha telefone pra eu ligar. App sozinho me deixa inseguro.",
  "Pra mim, o que vale é alguém de confiança ir até o carro. Não adianta marketplace bonito se eu tiver que ir longe pra resolver.",
  "Aqui em Natal mora muita gente em prédio. Minha filha assinaria na hora, eu prefiro oficina mesmo.",
  "Socorro mecânico. Na estrada de Natal pra Pipa quebrar é pesadelo — saber que tem resgate muda o jogo.",
  "Na primeira vez eu preciso falar com alguém. Se der problema, onde eu reclamo? Tem que ter telefone da Vibra, não só chat.",
  "Atendimento humano disponível. Preço claro. E oficina que eu tenho referência pra confirmar.",
  "Se puder agendar pelo telefone e não só pelo app, aí sim. Tecnologia com opção de falar com gente.",
  "Menu de robô sem saída. Se eu não conseguir falar com humano em três minutos, cancelo tudo.",
  "Revisão aqui é R$ 400 a 700. Óleo premium com filtro, uns R$ 300. Concessionária é mais cara, mas dá nota boa.",
  "Abasteço só no Petrobras há 30 anos. Premmia é meu cartão. Se virasse serviço, eu testava em sequência.",
  "Pago 15% a mais pela chancela Petrobras. Marca forte me dá paz — na minha idade isso vale dinheiro.",
  "Oficina que empurra serviço que não precisa. Isso eu percebo, e nunca mais volto.",
  "Ligação telefônica. Meu filho usa WhatsApp, eu prefiro o telefone. Uma vez por ano tá bom.",
  "Não confio. Carro é coisa mecânica, tem que sentir na mão. Foto no máximo serve pra mostrar pedreira que arrebentou o pneu.",
  "Se eu pudesse mudar uma coisa, seria ter o histórico do carro todo junto. Hoje é pasta física, nota fiscal perdida, caderno de anotação.",
  "Respeitem o idoso. Não é porque eu sou mais velho que pode me empurrar coisa. Honestidade é o que mais pesa.",
]);

export const MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA: EntrevistaResultado = {
  nome: "Lubrax+ Auto Resolve — Donos de veículos",
  stats: { personas: 4, blocos: 5, perguntas: 21, respostas: 84 },
  sintese_geral: {
    resposta_objetivo:
      "A dor é confiança e previsibilidade, não preço. Orçamento fechado e histórico unificado destravam adoção.",
    numeros: [
      { valor: "4 de 4", rotulo: "adiaram manutenção por dúvida", icone: "users" },
      { valor: "+10%", rotulo: "aceitam pagar com garantia de 6 meses", icone: "percent" },
      { valor: "R$ 400–600", rotulo: "ticket médio de revisão", icone: "currency" },
    ],
    highlights: [
      {
        texto: "Carro é ferramenta de trabalho — parada vira prejuízo direto de faturamento.",
        bloco_origem: "Problem-Solution Fit",
      },
      {
        texto: "Agendamento com orçamento fechado e pré-diagnóstico é o maior ganho percebido.",
        bloco_origem: "Utilidade",
      },
      {
        texto: "Cadastro duplicado depois do Premmia é o principal motivo de abandono.",
        bloco_origem: "Intenção de uso",
      },
      {
        texto: "Uso dos pontos Premmia em serviço automotivo é gatilho forte de primeira compra.",
        bloco_origem: "Adicionais e comunicação",
      },
    ],
    divergencias: [
      "Perfil profissional prioriza tempo e logística; perfil aposentado prioriza segurança e transparência de orçamento.",
    ],
    citacao_destaque: {
      texto:
        "Confiança na oficina, pra mim, vale mais que desconto. Se entregar orçamento fechado e respeitar o prazo, eu volto.",
      persona_id: "p-501",
    },
  },
  blocos: [
    {
      titulo: "Problem-Solution Fit",
      subtitulo:
        "O carro é ativo essencial — qualquer parada vira problema de agenda, confiança e dinheiro.",
      texto:
        "As respostas convergem em torno do carro como ativo essencial, indispensável para trabalho, rotina familiar ou deslocamento em cidades com transporte público frágil. Em todos os perfis, qualquer parada do veículo — seja manutenção preventiva ou imprevisto — se transforma num problema triplo de agenda, confiança e dinheiro. A dor mais recorrente não é o preço em si, mas a sensação de não saber se o orçamento está justo e se a oficina é confiável, sobretudo fora das grandes capitais.\n\nO padrão de decisão hoje é fortemente relacional: indicação de conhecido, mecânico \"de confiança\" que já atendeu antes, ou concessionária para veículos mais novos. Preço entra na conversa, mas raramente é o fator único: perdas por retrabalho, peça errada ou orçamento que \"cresce no meio do caminho\" são comuns e geram adiamento de serviços não urgentes.\n\nAs principais divergências aparecem no contexto de uso: para o perfil profissional (Técnico em Eletrônica, Produtor Rural) o carro é ferramenta de trabalho, e parada significa perda direta de faturamento; para o perfil acadêmico e o aposentado, a dor é mais de previsibilidade e segurança do que de produtividade. Em comum, todos mencionam ter adiado ao menos uma manutenção no último ano por dúvida sobre a oficina.",
      citacoes: [
        {
          texto:
            "Se o carro para, eu paro junto. Saio de Manaus pra cliente no interior e não tem como depender de Uber. Confiança na oficina, pra mim, vale mais que desconto.",
          persona_id: "p-501",
        },
        {
          texto:
            "Picape aqui é extensão do trabalho. Adiei uma troca de correia porque o mecânico novo não me passou segurança. Quase me deu dor de cabeça, aprendi.",
          persona_id: "p-502",
        },
        {
          texto:
            "Minha maior dor é não saber se o preço está justo. Eu comparo três orçamentos antes de decidir — e mesmo assim fico na dúvida.",
          persona_id: "p-503",
        },
      ],
    },
    {
      titulo: "Utilidade",
      subtitulo:
        "Hub de confiança e agendamento faz sentido; marketplace de peças e hub condomínio têm tração desigual.",
      texto:
        "Há convergência forte em torno da utilidade de um serviço que conecte o dono do carro a oficinas de confiança dentro do app do posto Petrobras — sobretudo pela promessa implícita de \"chancela\" da marca e pela integração com uma rotina que já existe (abastecimento). A funcionalidade mais desejada é agendamento e diagnóstico prévio, seguida por comparador de preço transparente.\n\nO marketplace automotivo (pneus, óleo, filtros) tem boa aderência entre os perfis mais técnicos, que costumam comprar peças online e levar à oficina; já entre perfis menos familiarizados com compra técnica, gera insegurança — preferem que a oficina escolha. Sobre o \"hub condomínio\", o apetite é desigual: em capitais com prédio vertical (Manaus, João Pessoa) faz sentido para lavagem, polimento e troca de óleo agendada; no interior ou em cidade menor, é percebido como supérfluo.\n\nUm insight relevante é que a utilidade percebida aumenta muito quando o serviço é enquadrado como \"rede credenciada Petrobras\" em vez de \"marketplace genérico\" — a marca do combustível é um atalho cognitivo de qualidade.",
      citacoes: [
        {
          texto:
            "Encontrar oficina boa perto, dentro do app que eu já uso pra abastecer? Isso sim me economiza tempo. Hoje eu gasto meia manhã pedindo indicação no grupo de WhatsApp.",
          persona_id: "p-501",
        },
        {
          texto:
            "Pneu eu compro online há anos. Se a Petrobras entrar com preço competitivo e entregar num parceiro perto, eu migro na hora.",
          persona_id: "p-502",
        },
        {
          texto:
            "Hub condomínio faz sentido pra mim. Aqui no prédio a gente já tem chaveiro, estética. Lavagem agendada com selo Petrobras eu assinaria.",
          persona_id: "p-503",
        },
        {
          texto:
            "Pra mim, o que vale é alguém de confiança ir até o carro. Não adianta marketplace bonito se eu tiver que ir longe pra resolver.",
          persona_id: "p-504",
        },
      ],
    },
    {
      titulo: "Intenção de uso",
      subtitulo:
        "Experimentariam no primeiro uso — desde que cadastro, oferta inicial e oficina mais próxima estejam calibrados.",
      texto:
        "Há forte intenção declarada de experimentar o Lubrax+ Auto Resolve no primeiro uso, principalmente por estar embarcado em um app já conhecido (Premmia / postos Petrobras). Os gatilhos de adesão mais citados são: oferta inicial clara (primeira troca de óleo com desconto ou brinde), oficina parceira próxima (até 15 minutos de carro), orçamento fechado antes do serviço e integração com o programa de fidelidade.\n\nAs barreiras mais mencionadas são previsíveis: cadastro longo, necessidade de repetir dados já informados no Premmia, ausência de oficina perto na primeira busca e desconfiança se a primeira oficina parceira apresentada for desconhecida na cidade. Em perfis mais conservadores (aposentado, produtor rural em cidade menor), aparece também a expectativa de atendimento humano como \"plano B\" — poder falar com alguém da Vibra por telefone se algo der errado.\n\nUm padrão interessante: quase todos os respondentes mencionam que abririam o serviço pela primeira vez motivados por uma urgência real (revisão atrasada, barulho estranho, pneu careca), não por curiosidade — o que indica que a ativação precisa estar bem resolvida no primeiro momento de dor.",
      citacoes: [
        {
          texto:
            "Se abrir o app, mostrar a oficina mais próxima e já trazer o orçamento fechado, eu vou. Mas se pedir cadastro novo depois do Premmia, eu desisto.",
          persona_id: "p-501",
        },
        {
          texto:
            "O gatilho pra eu testar seria um imprevisto — um barulho no carro, um pneu. Aí sim eu abriria o app sem pensar. Curiosidade pura não me tira do sofá.",
          persona_id: "p-503",
        },
        {
          texto:
            "Na primeira vez eu preciso falar com alguém. Se der problema, onde eu reclamo? Tem que ter telefone da Vibra, não só chat.",
          persona_id: "p-504",
        },
      ],
    },
    {
      titulo: "Percepção de valor",
      subtitulo:
        "Preço justo é conhecido — o delta aceitável por \"selo Petrobras\" gira entre 5% e 15%.",
      texto:
        "Há forte consenso sobre faixas de preço consideradas justas para revisão preventiva (R$ 350–600 em oficina independente, mais em concessionária) e troca de óleo premium com filtro (R$ 250–400). Os respondentes conhecem bem esses valores — são usuários maduros, que comparam três orçamentos em média. Nenhum perfil aceita surpresa no orçamento: \"crescer no meio do caminho\" é visto como quebra de contrato.\n\nO delta aceitável por ter \"selo Petrobras/Lubrax+\" gira entre 5% e 15% acima da oficina média, desde que acompanhado de três entregas: garantia estendida do serviço, histórico digital acessível e atendimento resolvido se der errado. O programa Premmia é forte âncora de valor — todos os respondentes acumulam pontos hoje no abastecimento, e há receptividade muito alta à ideia de usar/acumular esses pontos também em serviços automotivos.\n\nO principal \"custo escondido inaceitável\" é taxa de deslocamento não informada antes. Taxa de agendamento é tolerada se vier embutida no valor total. Diferença entre orçamento e valor final é o deal-breaker universal.",
      citacoes: [
        {
          texto:
            "Eu pago 10% a mais sem chorar se tiver garantia de seis meses e histórico digital. Hoje perco horas atrás da nota da última revisão.",
          persona_id: "p-502",
        },
        {
          texto:
            "Se eu puder usar meus pontos Premmia na troca de óleo, já vale. Acumulo ponto há três anos e quase nunca gasto.",
          persona_id: "p-501",
        },
        {
          texto:
            "Taxa extra no fim me tira do sério. Orçamento é orçamento. Se subir, perdeu o cliente — e perdeu a indicação também.",
          persona_id: "p-503",
        },
      ],
    },
    {
      titulo: "Adicionais e comunicação",
      subtitulo:
        "WhatsApp ganha com folga; diagnóstico remoto funciona como triagem, não como substituto.",
      texto:
        "Há preferência praticamente unânime por WhatsApp como canal principal de aviso de manutenção, seguido por push do app. E-mail é visto como \"aviso formal\" e SMS como excessivo. A frequência desejada é baixa: lembrete de revisão de acordo com quilometragem, aviso de promoção no máximo uma vez por mês e alerta em caso de recall.\n\nDiagnóstico remoto (foto, vídeo, leitura OBD) é bem aceito como triagem inicial — útil para pré-diagnóstico e orçamento estimado —, mas não como substituto da avaliação presencial quando há sintoma sério. Os perfis mais técnicos valorizam a ideia de enviar foto do painel ou vídeo do ruído antes de agendar; os menos técnicos preferem descrever por texto e deixar o diagnóstico com a oficina.\n\nUma melhoria recorrente em \"se pudesse mudar uma coisa\" é a unificação do histórico: saber tudo que foi feito no carro, em qualquer oficina, em um só lugar. Essa foi a funcionalidade com maior desejo espontâneo não pautado. Também apareceu demanda por transparência de peças (código, marca, procedência) e por garantia clara e acionável sem burocracia.",
      citacoes: [
        {
          texto:
            "WhatsApp é o canal. E-mail eu nem abro mais. Aviso no app só se for coisa importante, senão vira ruído.",
          persona_id: "p-501",
        },
        {
          texto:
            "Mandar um vídeo do ruído antes de ir na oficina pouparia muita viagem. Mas diagnóstico final tem que ser no carro, sem enrolar o cliente.",
          persona_id: "p-502",
        },
        {
          texto:
            "Se eu pudesse mudar uma coisa, seria ter o histórico do carro todo junto. Hoje é pasta física, nota fiscal perdida, caderno de anotação.",
          persona_id: "p-504",
        },
      ],
    },
  ],
  // Compat — espelha blocos[].texto
  sintese: {
    "Problem-Solution Fit": "",
    Utilidade: "",
    "Intenção de uso": "",
    "Percepção de valor": "",
    "Adicionais e comunicação": "",
  },
  sintese_perguntas: [
    {
      bloco: "Problem-Solution Fit",
      pergunta: "Conte um pouco sobre a sua relação com o seu carro no dia a dia. Para que ele é mais usado — trabalho, rotina familiar, lazer?",
      sintese:
        "Há forte convergência em torno do carro como ativo essencial da rotina, mas por razões distintas: para os perfis profissionais (técnico em campo, produtor rural), o veículo é ferramenta de trabalho com alta quilometragem diária; para os perfis não-profissionais, é ponto de conexão entre obrigações familiares e acadêmicas em cidades com transporte público frágil. Em todos os casos, o uso é diário — nenhum respondente descreveu o carro como item de lazer ocasional.",
    },
    {
      bloco: "Problem-Solution Fit",
      pergunta: "Quando foi a última vez que você precisou resolver algo no carro (manutenção, revisão, troca de peça, reparo)? Como foi essa experiência do início ao fim?",
      sintese:
        "As experiências recentes convergem em três pontos de atrito: disponibilidade de peça, prazo e preço percebido. Todos relataram alguma frustração — peça vinda de outro estado que atrasou o serviço, cobrança alta em concessionária ou insegurança com mecânico desconhecido. Apenas o perfil aposentado aceitou o preço mais alto pelo valor de garantia; os demais sentiram falta de transparência no orçamento.",
    },
    {
      bloco: "Problem-Solution Fit",
      pergunta: "Quais são as principais dores que você enfrenta hoje para manter o carro rodando (tempo, preço, confiança no serviço, logística, imprevistos)?",
      sintese:
        "O consenso aponta confiança e previsibilidade como dores maiores do que preço em si — certeza de que o orçamento é justo, evitar retrabalho e não ficar na mão na estrada. Nos perfis profissionais, tempo parado é a dor número um: minuto parado é dinheiro. Nos perfis não-profissionais, a dor central é transparência — saber se o valor cobrado corresponde ao serviço prestado.",
    },
    {
      bloco: "Problem-Solution Fit",
      pergunta: "Como você decide hoje onde levar o carro (indicação, proximidade, confiança, preço, marca)? O que pesa mais na escolha?",
      sintese:
        "A decisão é fortemente relacional e ancorada em indicação, histórico e confiança prévia — preço aparece como critério de desempate, quase nunca como critério primário. Há nuance relevante no perfil feminino, que adiciona transparência e respeito no atendimento como filtros obrigatórios; no perfil aposentado, a relação de 20 anos com a mesma oficina é o grande âncora, e perdê-la gera ansiedade explícita.",
    },
    {
      bloco: "Problem-Solution Fit",
      pergunta: "Existe algum momento em que você adia uma manutenção por falta de tempo, dinheiro ou confiança no serviço? Em que situação isso acontece?",
      sintese:
        "Todos declararam ter adiado algum serviço no último ano, com gatilhos diferentes: falta de tempo no perfil profissional, orçamento apertado no perfil acadêmico, desconfiança do mecânico novo no perfil rural. O único perfil que não adia é o aposentado — prioriza segurança acima de custo. Em comum, ninguém adia barulho novo ou sintoma de risco; a procrastinação vale apenas para preventivas.",
    },
    {
      bloco: "Utilidade",
      pergunta: "Se existisse um serviço, dentro do app do posto Petrobras, que te ajudasse a encontrar oficinas de confiança perto de você, isso faria sentido na sua rotina? Por quê?",
      sintese:
        "Convergência forte em torno da utilidade percebida de um hub de oficinas dentro do app Petrobras, desde que a lista traga estabelecimentos próximos, com nota pública e política de transparência. A promessa de 'chancela' da marca Petrobras é tratada como atalho cognitivo de qualidade e reduz o tempo hoje gasto pedindo indicação em grupos de WhatsApp. Apenas o perfil aposentado condicionou a adesão à existência de canal telefônico de suporte.",
    },
    {
      bloco: "Utilidade",
      pergunta: "Você imagina usar um marketplace automotivo (pneus, óleo, filtros, acessórios) dentro desse mesmo app? Em que situação usaria, em que situação não usaria?",
      sintese:
        "Aderência desigual ao marketplace: perfis mais técnicos já compram peças online (pneu, óleo, filtro) e migrariam para Petrobras se o preço for competitivo e a entrega for integrada com a oficina parceira; perfis menos familiarizados com especificação técnica preferem que a oficina decida qual peça usar, pois temem escolher errado. Há oportunidade clara no segmento técnico/profissional, tração menor no segmento não-técnico.",
    },
    {
      bloco: "Utilidade",
      pergunta: "Pense em um \"hub condomínio\" que leve serviços automotivos até o seu prédio (lavagem, polimento, troca de óleo agendada). Isso resolveria algo real para você ou seria supérfluo?",
      sintese:
        "Adesão dependente do contexto habitacional. Em capitais com prédio vertical (Manaus, João Pessoa), a ideia ressoa para lavagem, estética e troca de óleo agendada; no interior, em cidades menores ou em residência térrea, é percebida como supérflua. Padrão interessante: mesmo quem não assinaria para si acredita que familiares mais jovens assinariam.",
    },
    {
      bloco: "Utilidade",
      pergunta: "Que tipo de serviço agregado você sentiria mais falta hoje — diagnóstico rápido, agendamento digital, comparador de preço, garantia estendida, socorro mecânico?",
      sintese:
        "Os serviços mais desejados convergem para três categorias, nessa ordem: agendamento com diagnóstico prévio, comparador de preço transparente e garantia estendida. Socorro mecânico aparece como prioridade específica no perfil aposentado, que faz viagens de estrada. 'Diagnóstico rápido' só foi mencionado espontaneamente pelos perfis técnicos, sinalizando que o termo precisa ser traduzido para público leigo.",
    },
    {
      bloco: "Intenção de uso",
      pergunta: "Se esse serviço estivesse disponível amanhã no app que você já usa para abastecer, você experimentaria? O que te faria abrir o app uma primeira vez?",
      sintese:
        "Intenção declarada unânime de experimentar, ancorada na familiaridade prévia com o app Premmia. Os gatilhos de abertura variam: perfis profissionais abrem pela dor imediata (barulho, pneu careca), perfis menos técnicos abrem pela curiosidade quando há oferta introdutória clara. Todos condicionam a adesão ao fato de não precisar refazer cadastro já existente no Premmia.",
    },
    {
      bloco: "Intenção de uso",
      pergunta: "Quais seriam suas expectativas na primeira experiência (preço, tempo, qualidade, atendimento)? O que precisaria acontecer para você voltar a usar?",
      sintese:
        "Convergência em três expectativas básicas: orçamento fechado antes do serviço, prazo respeitado e atendimento sem surpresa. O que diferencia é o peso do canal humano — perfis mais jovens aceitam auto-serviço digital, o perfil aposentado exige telefone como 'plano B' para voltar a usar. Em todos, a primeira experiência precisa entregar o combinado literal, sem espaço para interpretação.",
    },
    {
      bloco: "Intenção de uso",
      pergunta: "Em uma rotina corrida, o que seria \"conveniência suficiente\" para você trocar o jeito atual de resolver o carro por um serviço novo?",
      sintese:
        "Conveniência suficiente é resumida por todos como abrir o app, ver preço fechado, agendar e pagar sem precisar ligar para ninguém. O perfil acadêmico reforçou o peso da previsibilidade de prazo e da opção de parcelamento dentro do app. O perfil aposentado preferiu conveniência intermediada — agendar por telefone e não só pelo app —, confirmando que conveniência 100% digital exclui uma fatia etária.",
    },
    {
      bloco: "Intenção de uso",
      pergunta: "O que te faria desistir na primeira tentativa (cadastro longo, preço ruim, falta de oficina perto, desconfiança da marca parceira)?",
      sintese:
        "Os deal-breakers convergem em três: cadastro repetido depois do Premmia, ausência de oficina próxima na primeira busca e oficina parceira desconhecida na cidade. O perfil aposentado acrescentou um deal-breaker específico — menu de robô sem saída rápida para humano: se não consegue falar com alguém em três minutos, cancela.",
    },
    {
      bloco: "Percepção de valor",
      pergunta: "O que você considera um preço justo para uma revisão preventiva completa hoje? E para uma troca de óleo premium com filtro?",
      sintese:
        "O mercado é bem conhecido por todos: revisão preventiva converge na faixa R$ 350–600 em oficina independente (até R$ 1.100 em concessionária de veículo maior); troca de óleo premium com filtro entre R$ 250–450. Variações refletem porte do veículo e cidade. O dado relevante é que nenhum respondente aceita surpresa no orçamento — qualquer valor que cresce no meio do serviço é lido como quebra de contrato.",
    },
    {
      bloco: "Percepção de valor",
      pergunta: "Como o programa de fidelidade Petrobras Premmia influencia sua escolha de posto? E influenciaria também sua escolha de oficina, se estivesse integrado?",
      sintese:
        "Consenso forte de que o Premmia é ponto de ancoragem — todos acumulam pontos no abastecimento hoje, vários acumulam há anos sem gastar. A expectativa unânime é poder usar/acumular esses pontos também em serviços automotivos, tratado como gatilho suficiente para primeira experiência. Integração Premmia → Auto Resolve aparece como 'win' óbvio que destrava adoção sem custo de marketing adicional.",
    },
    {
      bloco: "Percepção de valor",
      pergunta: "Você pagaria um pouco mais para ter a garantia de um serviço \"chancelado\" pela Petrobras/Lubrax+? Quanto a mais faria sentido?",
      sintese:
        "Há disposição clara a pagar 5–15% a mais pelo selo Petrobras/Lubrax+, condicionada a três entregas: garantia estendida do serviço, histórico digital acessível e atendimento resolvido em caso de problema. O delta aceito cresce com a idade — o perfil aposentado paga 15% sem questionar pela tranquilidade da marca forte; perfis mais jovens param em 10%.",
    },
    {
      bloco: "Percepção de valor",
      pergunta: "O que, para você, seria um \"custo escondido\" inaceitável nesse tipo de serviço (taxa de deslocamento, taxa de agendamento, diferença entre orçamento e valor final)?",
      sintese:
        "Deal-breaker quase universal: taxa de deslocamento não informada antes e diferença entre orçamento e valor final. Taxa de agendamento é tolerada se vier embutida no total. No perfil profissional apareceu também a questão da peça genérica cobrada como original — lida como golpe, não como custo. Transparência na nota fiscal (código, marca, procedência) é esperada como padrão mínimo.",
    },
    {
      bloco: "Adicionais e comunicação",
      pergunta: "Como você gostaria de ser avisado sobre a manutenção do carro — push do app, e-mail, WhatsApp, SMS? Com que frequência?",
      sintese:
        "Preferência praticamente unânime por WhatsApp como canal principal, seguido por push do app. E-mail é visto como formal, SMS como ruído. A frequência desejada é baixa — no máximo uma vez por mês —, com exceção de alertas objetivos (revisão por quilometragem, recall). O perfil aposentado é o único que ainda prefere ligação telefônica, com cadência anual.",
    },
    {
      bloco: "Adicionais e comunicação",
      pergunta: "Você confiaria em um diagnóstico feito remotamente (por foto, vídeo ou leitura OBD) antes de levar o carro à oficina? Em que condições?",
      sintese:
        "Confiança como triagem, não como substituto. Perfis técnicos valorizam poder enviar foto do painel ou vídeo do ruído para pré-diagnóstico e orçamento estimado; perfis menos técnicos preferem descrever por texto e deixar o diagnóstico presencial. O perfil aposentado recusa diagnóstico remoto em qualquer forma, argumentando que carro 'tem que sentir na mão'. Em comum, a decisão final deve ser presencial.",
    },
    {
      bloco: "Adicionais e comunicação",
      pergunta: "Se pudesse mudar uma única coisa na forma como resolve o carro hoje, o que seria? Por quê?",
      sintese:
        "Desejo espontâneo dominante: unificação do histórico do veículo em um só lugar — hoje fragmentado em notas fiscais perdidas, pastas físicas e cadernos de anotação. Esse foi o tema com maior convergência não pautada, atravessando todos os perfis. Apareceu também demanda por transparência de peça (mostrar peça antiga, explicar troca) e, no perfil feminino, por oficinas que tratem mulheres com respeito técnico.",
    },
    {
      bloco: "Adicionais e comunicação",
      pergunta: "Tem mais alguma coisa que você gostaria de compartilhar sobre a sua relação com o carro, com postos de combustível ou com oficinas?",
      sintese:
        "O que emergiu como livre foi pedido de atenção a públicos específicos: o perfil rural pediu que a cadeia Vibra não abandone o interior em favor da capital; o perfil feminino pediu oficinas que respeitem mulher; o aposentado pediu honestidade e respeito etário. Em comum, todos reforçaram que confiança é o eixo — pagam a mais por ela e trocam de oficina quando a sentem quebrada.",
    },
  ],
  personas: [
    {
      persona_id: "p-501",
      nome: "Leandro Fagundes Silva",
      info: { genero: "Masculino", idade: 38, ocupacao: "Técnico em Eletrônica", cidade: "Manaus, AM" },
      respostas: [],
    },
    {
      persona_id: "p-502",
      nome: "Rodrigo Almeida Bastos",
      info: { genero: "Masculino", idade: 46, ocupacao: "Produtor Rural", cidade: "Ribeirão Preto, SP" },
      respostas: [],
    },
    {
      persona_id: "p-503",
      nome: "Renata Moura Cavalcanti",
      info: { genero: "Feminino", idade: 41, ocupacao: "Professora Universitária", cidade: "João Pessoa, PB" },
      respostas: [],
    },
    {
      persona_id: "p-504",
      nome: "Eduardo Vinícius Araújo",
      info: { genero: "Masculino", idade: 63, ocupacao: "Aposentado (ex-bancário)", cidade: "Natal, RN" },
      respostas: [],
    },
  ],
};

// Mantém a chave `sintese` sincronizada com `blocos[].texto` (compat legada).
MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA.blocos.forEach((b) => {
  MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA.sintese[b.titulo] = b.texto;
});

// Injeta respostas in-character por persona_id.
const RESPOSTAS_POR_PERSONA_DONOS: Record<string, ReturnType<typeof buildRespostasDonos>> = {
  "p-501": RESPOSTAS_P501,
  "p-502": RESPOSTAS_P502,
  "p-503": RESPOSTAS_P503,
  "p-504": RESPOSTAS_P504,
};
MOCK_RESULTADOS_DONOS_VEICULOS_VIBRA.personas.forEach((p) => {
  p.respostas = RESPOSTAS_POR_PERSONA_DONOS[p.persona_id] ?? [];
});
