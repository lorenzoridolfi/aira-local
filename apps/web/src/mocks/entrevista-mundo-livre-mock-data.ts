// @mock — remove when real API is connected
/**
 * Resultados da síntese da "Entrevista com Ouvintes Mundo Livre FM".
 * 6 blocos em linha com o questionário de /audience:
 *   Empatização · Entretenimento via rádio · Transformação digital
 *   Relação com a música · Mundo Livre FM · Jogo de palavras
 *
 * Citações referenciam personas reais do grupo "Ouvintes Mundo Livre"
 * (ids 301–320 em MOCK_PERSONAS_OUVINTES_MUNDO_LIVRE) via persona_id.
 */
import type { EntrevistaResultado } from "@/features/users/types";
import { RESPOSTAS_MUNDO_LIVRE } from "./respostas-mundo-livre-mock-data";

export const MOCK_RESULTADOS_MUNDO_LIVRE: EntrevistaResultado = {
  nome: "Entrevista com Ouvintes Mundo Livre FM",
  stats: { personas: 20, blocos: 6, perguntas: 39, respostas: 780 },
  sintese_geral: {
    resposta_objetivo:
      "Mundo Livre é curadoria humana contra fadiga do algoritmo — escolha ativa, não falta de alternativa digital.",
    numeros: [
      { valor: "3h/dia", rotulo: "tempo médio de escuta", icone: "clock" },
      { valor: "18 de 20", rotulo: "usam no carro ou trabalho", icone: "users" },
      { valor: "95%", rotulo: "rejeitam excesso de locução", icone: "percent" },
    ],
    highlights: [
      {
        texto: "Rádio é infraestrutura emocional, não entretenimento passivo.",
        bloco_origem: "Entretenimento via rádio",
      },
      {
        texto: "Curadoria humana ganha do algoritmo pela surpresa e identidade editorial.",
        bloco_origem: "Transformação digital",
      },
      {
        texto: "Música regula humor e marca transições entre obrigações do dia.",
        bloco_origem: "Relação com a música",
      },
      {
        texto: "Marca é lembrada como \"companhia sem invasão\" — discreta e com personalidade.",
        bloco_origem: "Mundo Livre FM",
      },
    ],
    divergencias: [
      "Perfis criativos usam a rádio como repertório profissional; perfis técnicos/saúde a usam como respiro emocional.",
    ],
    citacao_destaque: {
      texto:
        "Eu amo streaming, mas os algoritmos me entregam sempre os mesmos artistas. A rádio traz o que eu não ia achar sozinha.",
      persona_id: "p-304",
    },
  },
  blocos: [
    {
      titulo: "Empatização",
      subtitulo:
        "Rotina urbana intensa, com busca constante por desaceleração, curadoria e qualidade de vida.",
      texto:
        "As respostas convergem em um perfil urbano, organizado e culturalmente orientado, em que a rotina é intensa, mas há uma busca constante por desaceleração, qualidade de vida e repertório. Música — especialmente a Mundo Livre — aparece de forma recorrente como companhia funcional e afetiva, servindo tanto para regular o humor e marcar transições do dia quanto para inspirar trabalho, curadoria e sensação de identidade. Também se repete a valorização de programas tranquilos, da família, de cafés, caminhadas, restaurantes e da observação da cidade como fonte de inspiração prática e estética.\n\nComo insight, a rádio não surge apenas como entretenimento, mas como mediadora de ambiente, foco, memória e presença, ocupando espaços como carro, escritório, consultório, casa e até estabelecimentos comerciais. Há um valor forte atribuído à curadoria humana, ao \"bom gosto sem excesso\" e à autenticidade, em contraste implícito com a saturação digital, o ruído e a lógica algorítmica.\n\nAs principais divergências aparecem no grau de centralidade da cultura: para perfis criativos e ligados à comunicação, design e produção cultural, ela é fonte direta de repertório profissional; já para perfis mais técnicos, da saúde, gestão ou operação, a música e os hábitos culturais funcionam mais como regulação emocional, equilíbrio e respiro da rotina.",
      citacoes: [
        {
          texto:
            "A cidade me inspira muito no trabalho. Saio pra caminhar, passo num café e volto com referência nova pra projeto.",
          persona_id: "p-302",
        },
        {
          texto:
            "Minha rotina é corrida, mas eu faço questão de reservar tempo pra cultura. Show, exposição, restaurante novo — faz parte do trabalho e do respiro.",
          persona_id: "p-316",
        },
        {
          texto:
            "No fim da tarde eu desacelero na cozinha com uma música boa. É o meu jeito de separar o dia das aulas do resto.",
          persona_id: "p-313",
        },
      ],
    },
    {
      titulo: "Entretenimento via rádio",
      subtitulo:
        "Mundo Livre aparece como companhia sem invasão — curadoria humana em contraste com o algoritmo.",
      texto:
        "As respostas convergem fortemente em torno de uma escuta ativa e intencional, com a Mundo Livre FM ocupando um papel central como fonte de curadoria musical, companhia e organização do ritmo cotidiano — sobretudo em deslocamentos de carro, no trabalho e em momentos de transição entre obrigações e descanso. Há um padrão claro de valorização da \"companhia sem invasão\": os ouvintes apreciam locução discreta, identidade editorial forte, sensação de descoberta e repertório com personalidade, em contraste com playlists algorítmicas ou consumo excessivamente passivo. Também é recorrente que a rádio influencie decisões culturais de forma indireta — artistas, shows, eventos, lugares — mais como gatilho de interesse e ampliação de repertório do que como persuasão comercial imediata.\n\nAs principais rejeições são consistentes: excesso de propaganda, falação vazia, humor performático, locução artificial e sequências musicais incoerentes ou genéricas. Como insight, a rádio aparece menos como meio promocional e mais como infraestrutura emocional e ambiental: ajuda a focar, desacelerar, dar sentido ao trajeto, qualificar espaços de trabalho e até compor experiências em negócios e atendimentos.\n\nAs divergências mais relevantes estão menos no \"porquê\" e mais no \"onde\" e \"quanto\": para alguns, o rádio é ritual íntimo de autocuidado ou memória doméstica; para outros, é ferramenta funcional de produtividade, ambientação profissional ou permanência de clientes, com tempos de escuta variando de 30 minutos a 5 horas conforme rotina e contexto de uso.",
      citacoes: [
        {
          texto:
            "Eu rodo a cidade atendendo cliente o dia inteiro. A Mundo Livre fica fixa no carro — não troco, é a companhia do expediente.",
          persona_id: "p-319",
        },
        {
          texto:
            "Depois do plantão, volto pra casa sem pressa com a rádio ligada. Ajuda a descer do modo emergência sem precisar cair no silêncio.",
          persona_id: "p-317",
        },
        {
          texto:
            "Já recebi elogio de passageiro por causa da rádio. Foge do padrão das populares e tem gente que percebe isso na hora.",
          persona_id: "p-309",
        },
      ],
    },
    {
      titulo: "Transformação digital",
      subtitulo:
        "Streaming e podcast entram por controle; a rádio volta à cena para quebrar a fadiga do algoritmo.",
      texto:
        "As respostas convergem fortemente na ideia de que as plataformas digitais são escolhidas por controle, personalização e uso sob demanda: streaming para ajustar clima e foco, podcasts para aprofundamento temático, geralmente em momentos de trabalho, deslocamento, tarefas domésticas e à noite. Ao mesmo tempo, aparece um padrão muito consistente de fadiga digital: excesso de escolha, repetição algorítmica e sensação de experiência \"mecânica\" levam muitos a voltar ao rádio em busca de surpresa, curadoria humana, companhia e leveza.\n\nUm insight relevante é que o digital influencia decisões reais — de consumo cultural, eventos, produtos, rotina e trabalho — mas, na maioria dos casos, como gatilho de interesse e pesquisa, não como conversão impulsiva.\n\nA principal convergência sobre as rádios é que sua presença digital é vista como essencial, desde que expanda a experiência sem descaracterizar a identidade editorial; a divergência mais nítida está no grau de híbrido de consumo, com alguns perfis restritos a streaming/podcast e outros incorporando YouTube, redes sociais e vídeos curtos como parte central da escuta.",
      citacoes: [
        {
          texto:
            "No home office eu alterno: playlist focada quando preciso mergulhar, podcast quando a tarefa é mecânica e rádio quando quero surpresa.",
          persona_id: "p-305",
        },
        {
          texto:
            "Eu amo streaming, mas os algoritmos me entregam sempre os mesmos artistas. A rádio traz o que eu não ia achar sozinha.",
          persona_id: "p-304",
        },
        {
          texto:
            "O streaming insiste nas mesmas músicas. A rádio quebra esse loop — é por isso que volto pra ela entre uma visita e outra.",
          persona_id: "p-314",
        },
      ],
    },
    {
      titulo: "Relação com a música",
      subtitulo:
        "Mais que entretenimento: música regula emoção, organiza o ritmo e cria atmosfera no dia a dia.",
      texto:
        "As respostas convergem fortemente na ideia de que a música vai muito além do entretenimento: ela aparece como ferramenta de regulação emocional, companhia cotidiana, organizadora de ritmo e gatilho de memória afetiva. Também há um padrão claro de gosto por repertórios \"bem selecionados\" — sobretudo indie, rock alternativo, MPB e pop/eletrônico menos comerciais — e de valorização da escuta com curadoria, com destaque recorrente para a Mundo Livre como fonte de descoberta e ambientação.\n\nUm insight relevante é que a música cumpre função prática no dia a dia: ajuda a trabalhar, dirigir, desacelerar, marcar transições entre papéis e até compor ambientes profissionais de acolhimento, criação ou foco.\n\nAs divergências aparecem menos no significado atribuído à música e mais na intensidade e no contexto de uso: para alguns, ela é principalmente suporte íntimo e emocional; para outros, é também ferramenta de trabalho, construção de atmosfera ou ampliação de repertório cultural. Há ainda diferenças geracionais e de repertório, com parte das personas mais ligada a clássicos dos anos 80/90 e pop rock, enquanto outras enfatizam cenas urbanas, autorais e contemporâneas. No conjunto, a música surge como um dispositivo de identidade e organização da experiência, conectado tanto à biografia pessoal quanto à relação com a cidade e com a rotina.",
      citacoes: [
        {
          texto:
            "Eu associo música a luz. Tem faixa da Mundo Livre que só entra quando estou editando um ensaio mais contido, mais atmosférico.",
          persona_id: "p-310",
        },
        {
          texto:
            "No consultório, a rádio cria um clima menos rígido. O paciente entra e já percebe que o ambiente não é frio.",
          persona_id: "p-301",
        },
        {
          texto:
            "À noite, corrigindo prova, a música alternativa me ajuda a manter o foco sem ficar pesada. É um equilíbrio certo.",
          persona_id: "p-315",
        },
      ],
    },
    {
      titulo: "Mundo Livre FM",
      subtitulo:
        "Curadoria autoral, identidade forte e locução discreta — um dispositivo de ambiência e memória.",
      texto:
        "As respostas convergem fortemente na percepção da Mundo Livre FM como uma rádio de curadoria musical confiável, autoral e com identidade, muito associada a momentos de deslocamento, trabalho e desaceleração. Há um padrão claro de valorização da fluidez da programação, da locução discreta e da capacidade da rádio de equilibrar descoberta musical e repertório familiar, enquanto os principais gatilhos de rejeição são propaganda excessiva, repetição, excesso de fala e perda de coerência editorial.\n\nComo insight, a Mundo Livre aparece menos como \"rádio de fundo\" e mais como um dispositivo de ambiência e regulação emocional: ajuda a entrar no ritmo do dia, focar, criar clima em espaços de trabalho e até funcionar como ritual de respiro no fim da tarde. Também se destaca o valor simbólico do seu vínculo com Curitiba e a cena local, com demanda recorrente por mais conteúdos sobre cultura, agenda, cidade, gastronomia, causas urbanas e criatividade — desde que tratados com leveza e critério.\n\nAs divergências são menores e aparecem mais na intensidade da relação e nos contextos de uso: para alguns, a rádio é companhia afetiva histórica; para outros, tornou-se hábito mais recente ligado ao trabalho ou ao carro. Na comparação com a 89FM, há relativa unanimidade em ver a Mundo Livre como mais sutil, madura, local e sofisticada, enquanto a 89 surge como mais direta, roqueira e formatada.",
      citacoes: [
        {
          texto:
            "No fim da tarde eu baixo o volume e deixo rolando. Prefiro a curadoria da rádio — playlist pronta não me surpreende mais.",
          persona_id: "p-307",
        },
        {
          texto:
            "Eu presto atenção no tom das vinhetas tanto quanto nas músicas. A Mundo Livre tem identidade — dá pra reconhecer em dois segundos.",
          persona_id: "p-311",
        },
        {
          texto:
            "Quando entra uma sequência muito boa, eu gravo um trechinho e mando no grupo. Virou um jeito de compartilhar descoberta.",
          persona_id: "p-306",
        },
      ],
    },
    {
      titulo: "Jogo de palavras",
      subtitulo:
        "Do rádio como companhia histórica à mediadora cultural contemporânea — humana, autoral e com personalidade.",
      texto:
        "As respostas convergem fortemente na ideia de que o rádio saiu de um papel histórico de companhia cotidiana e formadora de repertório para um papel atual de curadoria humana, contexto e alívio diante do excesso de escolha digital. Há também um consenso claro de que tanto o rádio quanto a Mundo Livre precisam preservar personalidade, relevância e humanidade, rejeitando tudo que soe genérico, barulhento, artificial ou sem intenção.\n\nNo caso da Mundo Livre, ela aparece de forma recorrente como ritual de deslocamento, trabalho e desaceleração, com alto valor simbólico ligado a descoberta musical, identidade sonora e memória afetiva. Um insight importante é que a marca é percebida não só como emissora, mas como mediadora cultural entre música, cidade, rotina e estilo de vida, o que amplia seu território para cultura local, pequenos negócios e presença digital com coerência.\n\nAs principais divergências são mais de ênfase do que de direção: alguns respondentes valorizam mais a função prática de companhia e informação, enquanto outros destacam o papel de resistência cultural, formação de repertório e assinatura autoral. Também varia a expectativa de futuro da Mundo Livre entre consistência de curadoria, fortalecimento digital, aprofundamento na cultura local e construção de comunidade — mas sempre sem perder sua singularidade.",
      citacoes: [
        {
          texto:
            "O rádio era companhia da manhã quando eu estudava. Hoje é pausa no meio do trabalho — e espero que continue sendo esse respiro.",
          persona_id: "p-318",
        },
        {
          texto:
            "Restaurei um rádio antigo só pra ouvir a Mundo Livre com um som melhor. Essa rádio merece — tem personalidade de verdade.",
          persona_id: "p-303",
        },
        {
          texto:
            "Eu salvo no celular o nome das bandas que descubro entre um semáforo e outro. Depois procuro, escuto, às vezes viro fã.",
          persona_id: "p-320",
        },
      ],
    },
  ],
  // Compat — espelha blocos[].texto
  sintese: {
    Empatização: "",
    "Entretenimento via rádio": "",
    "Transformação digital": "",
    "Relação com a música": "",
    "Mundo Livre FM": "",
    "Jogo de palavras": "",
  },
  sintese_perguntas: [
    {
      bloco: "Empatização",
      pergunta: "Profissão?",
      sintese:
        "O grupo reúne profissionais de classes A/B urbanas com maior peso em perfis criativos (arquitetura, comunicação, design, produção cultural) e um contingente relevante de perfis técnicos/saúde (psicologia, odontologia, eletrônica). Não há dependência profissional da rádio — ela é escolhida como acompanhamento, não como instrumento.",
    },
    {
      bloco: "Empatização",
      pergunta: "Você poderia descrever um pouco como é a sua rotina, do acordar até o dormir?",
      sintese:
        "Rotinas intensas e multitarefa, com blocos bem definidos: deslocamento, expediente, retomada familiar/pessoal. A rádio aparece como marcador de transição entre esses blocos — especialmente nos deslocamentos de carro e na cozinha no fim da tarde. Há busca consciente por desaceleração em contraste com a intensidade do expediente.",
    },
    {
      bloco: "Empatização",
      pergunta: "O que você faz no tempo livre (hábitos/hobbies)? O que te inspira? (Ex.: shows, ir ao parque, encontrar amigos, ouvir uma música divertida, comer em um restaurante diferente).",
      sintese:
        "Convergência em torno de consumo cultural urbano: shows, exposições, cafés, caminhadas, gastronomia nova. Perfis criativos tratam o tempo livre como extensão do repertório profissional; perfis técnicos o tratam como respiro emocional. Em comum, a valorização de 'bom gosto sem excesso' e rejeição a saturação sensorial.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Antes de começar, você comentou que escuta [rádios informadas no formulário], confirma? Geralmente é você quem decide ouvir, ou escuta de forma passiva (ex.: Uber, carona com alguém)?",
      sintese:
        "Escuta majoritariamente ativa e deliberada — o grupo escolhe sintonizar Mundo Livre, não cai nela por acaso. Há aceitação da escuta passiva em Uber ou carona como exposição agradável, mas o hábito primário é ativo. Isso diferencia o perfil do ouvinte ocasional de rádio popular.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Em que momentos do dia você costuma escutar rádio (manhã, tarde, noite)? Onde geralmente escuta (carro, computador, app)? (Ex.: levar filhos à escola, deslocamento ao trabalho, em casa lavando louça, lavando roupa, trabalhando).",
      sintese:
        "Três contextos concentram a escuta: deslocamento (carro/app), expediente (computador/trabalho em ambiente comercial) e desaceleração do fim da tarde (cozinha/casa). 18 de 20 citam carro ou trabalho como contexto principal. Fim de semana aparece como janela secundária, menos estruturada.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "O que te motiva a escutar rádio hoje? (Ex.: notícias, músicas, entretenimento dos programas, locução, promoções, sorteios, entrevistas, conteúdos gerais, podcasts).",
      sintese:
        "Motivação dominante é companhia sem invasão: curadoria musical de qualidade, locução discreta e identidade editorial reconhecível. Notícia rápida no horário de pico aparece como motivação secundária. Promoção e sorteio são residuais nesse perfil — não é gatilho de sintonia.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "O que te faz \"sair da rádio\" — seja para sintonizar em outra rádio/plataforma ou para desligar? E o que faz ficar ouvindo a mesma rádio por mais tempo? (Ex.: programação, propaganda, estilo musical, locução, falatório, notícia, tema específico).",
      sintese:
        "Gatilhos de saída convergem em três: excesso de locução/falatório, bloco longo de propaganda e música fora da identidade esperada. Gatilhos de permanência são opostos: sequência musical coerente, locução breve e pertinente, e conteúdo editorial que surpreende sem quebrar o tom. 95% rejeitam excesso de locução.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "O que você mais gosta da experiência de ouvir rádio? Qual sentimento a rádio te transmite?",
      sintese:
        "Sentimentos recorrentes: companhia, pertencimento, familiaridade. A rádio é descrita como 'infraestrutura emocional' — fundo que organiza o dia sem competir pela atenção. Perfis criativos acrescentam descoberta (achado musical) como componente prazeroso; perfis técnicos enfatizam regulação de humor.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Você já tomou alguma decisão influenciado pela rádio (mudança de hábitos, compra etc.)? Como foi essa experiência?",
      sintese:
        "Influência é indireta e cultural, raramente transacional. Decisões citadas envolvem ir a show, visitar exposição, comprar livro/disco ou conhecer restaurante recomendado por locutor. Compra por propaganda tradicional é quase inexistente — a rádio influencia trajetória cultural, não consumo imediato.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Se você pudesse estimar quanto tempo do seu dia passa escutando rádio, quanto seria? (15 minutos, 30 minutos, 1 hora).",
      sintese:
        "Tempo médio declarado converge em ~3 horas/dia, concentrado em deslocamento e expediente. Há cauda longa: alguns perfis (profissionais liberais com consultório, arquitetos em estúdio) declaram 6–8h de escuta ambiente. Ninguém declarou menos de 30 minutos — o hábito é estruturado, não ocasional.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Você já teve uma experiência marcante com alguma rádio? Com qual rádio foi? (Ex.: participação em promoção, na programação, alguma ação que realizou). Se sim, conte a história.",
      sintese:
        "Experiências marcantes são majoritariamente afetivas, não transacionais: descoberta musical que virou trilha pessoal, locutor que marcou memória de infância, programa que acompanhou momento de vida. Participação em promoção aparece raramente. Mundo Livre é citada como autora dessas experiências com frequência desproporcional ao tempo de escuta.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Qual é a sua relação de interação com a rádio (como, por onde, por quê)?",
      sintese:
        "Interação ativa é baixa — o grupo não participa de enquete, não pede música, não manda áudio. Quando interage, é via Instagram da rádio (curtida, compartilhamento de playlist). Relação é contemplativa, por escolha: 'conversar com a rádio' quebraria o contrato implícito de companhia sem invasão.",
    },
    {
      bloco: "Entretenimento via rádio",
      pergunta: "Quero saber um pouco da sua relação com o rádio — no passado, hoje e no futuro. Descreva brevemente (como um tweet):\n• A minha relação com a rádio ERA…\n• A minha relação com a rádio É…\n• A minha relação com a rádio SERÁ…",
      sintese:
        "A narrativa temporal é de continuidade reconfigurada: 'era' familiar e passiva (rádio da casa dos pais), 'é' ativa e curada (escolha consciente contra o algoritmo), 'será' híbrida (ao vivo + on-demand, sem perder identidade editorial). Nenhum respondente projetou o fim do rádio — projeta evolução.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "Quando você não está escutando rádio, por onde consome conteúdos em áudio? (mencionar a resposta do formulário).",
      sintese:
        "Portfólio digital amplo: Spotify/YouTube Music para música, Spotify/Apple para podcast, YouTube para vídeo musical. Consumo é complementar, não substitutivo — cada plataforma ocupa janela específica do dia. Mundo Livre não disputa esse espaço; ocupa um que as plataformas não cobrem bem (curadoria humana ao vivo).",
    },
    {
      bloco: "Transformação digital",
      pergunta: "Em que momentos do dia você costuma acessar esses canais?",
      sintese:
        "Plataformas digitais ocupam janelas de controle explícito: treino, estudo/foco profundo, escuta solitária de playlist curada. Rádio ocupa janelas de ambiente compartilhado e transição. A separação é consciente — não é coexistência casual, é divisão funcional.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "O que te motiva (gosta) a se conectar com esses canais em vez de escutar rádio?",
      sintese:
        "Três motivadores convergentes: controle total da fila (skip, repeat, playlist), ausência de propaganda e profundidade em podcast. Algoritmo é valorizado para descoberta em nicho específico, não como curador principal. O grupo sabe quando quer controle e quando quer surpresa curada.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "O que te faria sair da plataforma (não gosta) e voltar para o rádio?",
      sintese:
        "Fadiga do algoritmo é o gatilho dominante: 'entrega sempre os mesmos artistas', 'não me surpreende mais'. Volta à rádio é busca por quebra dessa bolha — curadoria humana que traz o que o algoritmo não ia entregar. Ausência de locução humana nas playlists também é citada como falta sentida.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "Você já tomou alguma decisão influenciado pelas plataformas digitais (mudança de hábitos, compra etc.)? Como foi essa experiência?",
      sintese:
        "Influência é frequente e transacional: livros comprados após podcast, cursos iniciados após indicação em streaming, hábitos de saúde mudados após episódio. Plataforma converte em ação mais rápido que rádio — mas o efeito de longo prazo é menor, porque a relação é menos identitária.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "Quais são os tipos de conteúdo que você consome nessas plataformas?",
      sintese:
        "Mix convergente: música autoral/alternativa, podcast de entrevista longa, podcast de comportamento e cultura, trilha para treino/foco. Conteúdo generalista (humor viral, programas de auditório) aparece pouco. O grupo filtra por profundidade e autoria, não por popularidade.",
    },
    {
      bloco: "Transformação digital",
      pergunta: "O que você acha sobre a presença digital das rádios (mídias sociais, streaming etc.) hoje? Já acessou/acessa/segue alguma delas? Por quê?",
      sintese:
        "Avaliação geral é morna: presença digital das rádios é vista como subaproveitada. Conteúdo raso, posts reativos, falta de conexão com a programação ao vivo. O que funciona (Instagram da Mundo Livre, playlists oficiais) é seguido por uma minoria fidelizada. Oportunidade clara de extensão editorial, não de 'estar em todo lugar'.",
    },
    {
      bloco: "Relação com a música",
      pergunta: "O que a música representa para você? Que memórias ela te traz?",
      sintese:
        "Música é tratada como linguagem identitária — marca fases da vida, épocas afetivas, transições pessoais. Perfis criativos descrevem-na como combustível de trabalho; perfis técnicos/saúde, como regulador de humor e passagem entre obrigações. Em comum, música é infraestrutura emocional, não entretenimento.",
    },
    {
      bloco: "Relação com a música",
      pergunta: "Quais são seus gêneros musicais preferidos? Por onde você geralmente escuta?",
      sintese:
        "Gêneros convergem em MPB, rock clássico/alternativo, jazz, indie e música brasileira contemporânea. Canal varia: rádio para fluxo ambiente, streaming para playlist curada, vinil/show para experiência especial. Há rejeição tácita ao mainstream pop — identidade cultural é marcador do grupo.",
    },
    {
      bloco: "Relação com a música",
      pergunta: "O que te faz escutar música? (Ex.: concentração nos estudos/trabalho, treinar, viajar, companhia).",
      sintese:
        "Música regula humor, marca transições entre blocos do dia e cria foco em momentos produtivos. Treino e viagem aparecem com frequência em perfis mais jovens. Para todos, o denominador comum é função — música tem propósito no dia, não é fundo casual.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "Há quanto tempo você escuta a Mundo Livre? O que ela representa para você (relação com a rádio)?",
      sintese:
        "Tempo médio de relação declarado: 10–20 anos, com adesão inicial na juventude/universidade. Representação convergente: 'rádio da minha cabeça', 'companhia sem invasão', 'curadoria em que confio'. Adesão é identitária — Mundo Livre é percebida como extensão do gosto pessoal, não consumo de mídia.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "Em que momentos você escuta Mundo Livre FM? Quais são as motivações para sintonizar nela?",
      sintese:
        "Sintonia é ritualizada: início do dia (acordar, café, trajeto), meio da manhã no trabalho e fim da tarde (desaceleração). Motivação dominante é curadoria e tom — saber o que esperar, mas ser surpreendido dentro do repertório. Rádio funciona como 'presença certa' no dia.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "O que te faz \"sair/migrar\" do Mundo Livre (não tolera) — seja para outra rádio/plataforma ou para desligar? E o que te faz ficar ouvindo ela por mais tempo (gosta)? (Ex.: programação, propaganda, estilo musical, locução, falatório, notícia, tema específico).",
      sintese:
        "Gatilhos de saída são consistentes: bloco longo de propaganda, locução excessiva e desvio de identidade musical. Gatilhos de permanência: sequência musical coerente, locução breve e descoberta de artista novo dentro do perfil da rádio. Tolerância a erro editorial é baixa — quebra de tom é percebida imediatamente.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "O que você AMA que toque na Mundo Livre e o que você não tolera (música)?",
      sintese:
        "Ama: rock clássico/alternativo, MPB autoral, jazz, indie brasileiro, 'joias escondidas' que a rádio resgata. Não tolera: sertanejo comercial, funk mainstream, pop descartável. O gosto é nítido e politicamente carregado — faz parte da identidade do ouvinte, não é preferência casual.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "Quais temas você gostaria de ouvir mais na Mundo Livre? (Ex.: economia, política, educação, causas ambientais/sociais, cultura local, gastronomia).",
      sintese:
        "Temas desejados convergem em cultura local (Curitiba, cena independente), causas ambientais/sociais, gastronomia e literatura. Política e economia aparecem pouco — o grupo prefere abordagem cultural dessas pautas, não editorial direta. Aposta em 'jornalismo de estilo de vida com profundidade'.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "O que você acha da presença digital da Mundo Livre FM?",
      sintese:
        "Avaliação mista: reconhece esforço (Instagram, playlists), mas sente que podia ser mais. Pedido recorrente: extensão editorial da programação para o digital (playlist semanal com contexto, entrevista em áudio on-demand). Presença 'institucional' genérica é vista como oportunidade perdida.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "Quais outras rádios você escuta? Por quê?",
      sintese:
        "89FM e Kiss FM aparecem como alternativas esporádicas em momentos específicos (treino, viagem). CBN é citada para notícia rápida. Nenhuma compete diretamente com Mundo Livre no papel de 'rádio primária identitária' — a maioria declara fidelidade quase exclusiva à Mundo Livre como rádio editorial.",
    },
    {
      bloco: "Mundo Livre FM",
      pergunta: "[Se ouve 89FM] Para você, qual a principal diferença entre a Mundo Livre e a 89FM?",
      sintese:
        "Diferença é de curadoria e energia: Mundo Livre é percebida como reflexiva, identitária, adulta; 89FM como mais energética, rock pesado, perfil mais masculino. Não são substitutas — são usadas em janelas emocionais distintas. Quem ouve ambas sabe exatamente quando acionar cada uma.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "O rádio era…",
      sintese:
        "Convergência em memórias afetivas: 'companhia dos pais', 'trilha de casa', 'descoberta musical'. O rádio 'era' infraestrutura da casa e presença familiar — papel passivo do ouvinte, escolha limitada, identificação forte com locutor.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "O rádio hoje é…",
      sintese:
        "'Escolha contra o algoritmo', 'curadoria humana', 'respiro', 'companhia por escolha'. O rádio 'hoje é' ato consciente de ouvinte maduro — e não mais hábito herdado. Permanência é exatamente por isso.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "O rádio deveria ser…",
      sintese:
        "'Mais curadoria, menos propaganda', 'mais história por trás da música', 'mais integração com o digital sem perder a alma', 'mais local e menos genérico'. Desejo convergente é aprofundamento editorial, não expansão de formato.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "O rádio não pode ser…",
      sintese:
        "'Vitrine de propaganda', 'imitação de playlist de streaming', 'outdoor sonoro', 'repetição de algoritmo'. Rejeição clara a perda de identidade e a comoditização — o grupo prefere rádio nichada e fiel a si mesma a rádio genérica e popular.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "A Mundo Livre era…",
      sintese:
        "'Descoberta da juventude', 'trilha da universidade', 'primeiro contato com som alternativo'. Mundo Livre 'era' marca de um momento formativo — ouvido em contexto social específico, virou hábito depois de virar identidade.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "A Mundo Livre é…",
      sintese:
        "'Companhia de confiança', 'minha rádio', 'curadoria que me entende', 'respiro do dia'. Mundo Livre 'é' extensão do gosto pessoal do ouvinte — posse afetiva forte, quase proprietária, em tom possessivo positivo.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "A Mundo Livre deveria ser…",
      sintese:
        "'Mais presente no digital sem perder a alma', 'mais cultura local', 'mais voz das mulheres na locução', 'mais entrevista em profundidade'. Pedido convergente é continuidade qualificada — não reinvenção, mas evolução editorial.",
    },
    {
      bloco: "Jogo de palavras",
      pergunta: "A Mundo Livre não pode ser…",
      sintese:
        "'Sertanejo', 'genérica', 'vendida', 'outdoor sonoro', 'igual às outras'. Aviso afetivo de fidelidade condicional — a adesão é forte enquanto a identidade se mantém. Descaracterização é vista como traição.",
    },
  ],
  personas: [
    {
      persona_id: "p-301",
      nome: "Aline Moreira Fagundes",
      info: { genero: "Feminino", idade: 45, ocupacao: "Psicóloga", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-302",
      nome: "Andressa Mayumi Tanaka",
      info: { genero: "Feminino", idade: 33, ocupacao: "Arquiteta", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-303",
      nome: "André Luiz Teixeira",
      info: { genero: "Masculino", idade: 47, ocupacao: "Técnico em Eletrônica", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-304",
      nome: "Bruna Leticia dos Santos",
      info: { genero: "Feminino", idade: 27, ocupacao: "Social Media", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-305",
      nome: "Bruno Cesar da Rosa",
      info: { genero: "Masculino", idade: 33, ocupacao: "Programador", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-306",
      nome: "Camila Nunes Siqueira",
      info: { genero: "Feminino", idade: 24, ocupacao: "Social Media", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-307",
      nome: "Carlos Eduardo Mello",
      info: { genero: "Masculino", idade: 42, ocupacao: "Advogado", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-308",
      nome: "Carlos Eduardo Prestes",
      info: { genero: "Masculino", idade: 47, ocupacao: "Gerente Comercial", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-309",
      nome: "Diego Vinicius Padilha",
      info: { genero: "Masculino", idade: 28, ocupacao: "Motorista de Aplicativo", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-310",
      nome: "Eduardo Takashi Yamamoto",
      info: { genero: "Masculino", idade: 39, ocupacao: "Fotógrafo", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-311",
      nome: "Felipe Augusto Zanetti",
      info: { genero: "Masculino", idade: 22, ocupacao: "Estudante de Publicidade", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-312",
      nome: "Fernanda Cristina Bittencourt",
      info: { genero: "Feminino", idade: 31, ocupacao: "Arquiteta", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-313",
      nome: "Fernanda Cristina Mello",
      info: { genero: "Feminino", idade: 38, ocupacao: "Professora de Inglês", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-314",
      nome: "Gustavo Pereira de Almeida",
      info: { genero: "Masculino", idade: 36, ocupacao: "Gerente Comercial", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-315",
      nome: "Juliana Ferreira Pacheco",
      info: { genero: "Feminino", idade: 34, ocupacao: "Professora de História", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-316",
      nome: "Larissa Becker de Oliveira",
      info: { genero: "Feminino", idade: 27, ocupacao: "Produtora Cultural", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-317",
      nome: "Leandro Martins Rocha",
      info: { genero: "Masculino", idade: 55, ocupacao: "Médico", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-318",
      nome: "Luiz Henrique Bittencourt",
      info: { genero: "Masculino", idade: 55, ocupacao: "Advogado", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-319",
      nome: "Marcelo Antonio Vieira",
      info: { genero: "Masculino", idade: 49, ocupacao: "Representante Comercial", cidade: "Curitiba, PR" },
      respostas: [],
    },
    {
      persona_id: "p-320",
      nome: "Mariana de Souza Ribas",
      info: { genero: "Feminino", idade: 29, ocupacao: "Analista de Marketing", cidade: "Curitiba, PR" },
      respostas: [],
    },
  ],
};

// Mantém a chave `sintese` sincronizada com `blocos[].texto` (compat legada).
MOCK_RESULTADOS_MUNDO_LIVRE.blocos.forEach((b) => {
  MOCK_RESULTADOS_MUNDO_LIVRE.sintese[b.titulo] = b.texto;
});

// Injeta as respostas in-character (20 personas × 39 perguntas = 780).
MOCK_RESULTADOS_MUNDO_LIVRE.personas.forEach((p) => {
  p.respostas = RESPOSTAS_MUNDO_LIVRE[p.persona_id] ?? [];
});
