// @mock — remove when real API is connected
import type { EntrevistaResultado } from "@/features/users/types";

export const MOCK_RESULTADOS: EntrevistaResultado = {
  nome: "Validação de Proposta de Valor — Revenda de Combustíveis",
  stats: { personas: 5, blocos: 3, perguntas: 9, respostas: 45 },
  blocos: [
    {
      titulo: "Validação de dores",
      subtitulo: "Guerra de preços, ociosidade e falta de fidelidade são dores latentes confirmadas",
      texto: "Valida se as dores que a solução se propõe a resolver (guerra de preços, ociosidade, falta de fidelidade) são latentes para o dono do posto.\n\nOs revendedores enfrentam uma volatilidade severa que compromete o planejamento financeiro.\n\nA \"guerra de preços\" é vista como uma armadilha de curto prazo que corrói o patrimônio e desorganiza o mercado. Existe uma dificuldade latente em fechar contratos diretos com frotas devido à falta de garantias de volume e segurança jurídica.\n\nA proposta de uma \"lógica de atacado\" separada da pista é unanimemente aceita como uma solução inteligente para capturar volume sem degradar o preço público.",
      citacoes: [
        { texto: "A maior dificuldade é a oscilação do movimento, tem semana que gira e tem outra que cai sem aviso.", persona_id: "mock-p-001" },
        { texto: "Se eu conseguir vender mais sem desorganizar minha política de preço na bomba, eu vejo valor nisso.", persona_id: "mock-p-002" },
        { texto: "No longo prazo, minha estratégia é preservar caixa, patrimônio e reputação: não ganhar movimento hoje e perder rentabilidade amanhã.", persona_id: "mock-p-003" },
      ],
    },
    {
      titulo: "Percepção de valor",
      subtitulo: "Separar preço de pista e atacado é o ponto de maior interesse entre revendedores",
      texto: "Explora como os revendedores avaliam a proposta de valor apresentada e quais elementos geram mais interesse ou resistência.\n\nA possibilidade de atrair frotistas sem impactar o preço da bomba é o ponto de maior interesse. O modelo de contratos com volume mínimo garantido reduz o risco percebido.\n\nHá resistência pontual à adoção de tecnologia entre operadores mais tradicionais, mas a maioria reconhece que a digitalização é inevitável para manter competitividade.",
      citacoes: [
        { texto: "Se eu puder atender frota sem mexer no preço da bomba, isso muda o jogo pra mim.", persona_id: "mock-p-004" },
        { texto: "Tecnologia me assusta um pouco, mas sei que não tem como fugir. Ou eu me adapto ou fico pra trás.", persona_id: "mock-p-002" },
        { texto: "O que me segurou até hoje foi o risco. Se tem volume garantido, a conversa muda.", persona_id: "mock-p-005" },
      ],
    },
    {
      titulo: "Disposição para adoção",
      subtitulo: "Período de teste e ROI comprovado em 90 dias são os gatilhos decisivos",
      texto: "Avalia a prontidão dos donos de posto para adotar a solução e os principais gatilhos de decisão.\n\nA maioria dos entrevistados adotaria a solução se houvesse um período de teste sem compromisso. O fator decisivo é a comprovação de ROI nos primeiros 90 dias.\n\nRevendedores com mais de um posto demonstram maior urgência na adoção, pois enfrentam dificuldades de padronização de preços entre unidades.",
      citacoes: [
        { texto: "Me dá 90 dias pra testar e, se funcionar, eu assino na hora.", persona_id: "mock-p-001" },
        { texto: "Quem tem mais de um posto sabe a dor de cabeça que é manter preço coerente entre as unidades.", persona_id: "mock-p-003" },
        { texto: "Eu recomendaria sim, mas só depois de ver o resultado no meu caixa.", persona_id: "mock-p-005" },
      ],
    },
  ],
  sintese: {
    "Validação de dores":
      "Valida se as dores que a solução se propõe a resolver (guerra de preços, ociosidade, falta de fidelidade) são latentes para o dono do posto.\n\nOs revendedores enfrentam uma volatilidade severa que compromete o planejamento financeiro.\n\nA \"guerra de preços\" é vista como uma armadilha de curto prazo que corrói o patrimônio e desorganiza o mercado. Existe uma dificuldade latente em fechar contratos diretos com frotas devido à falta de garantias de volume e segurança jurídica.\n\nA proposta de uma \"lógica de atacado\" separada da pista é unanimemente aceita como uma solução inteligente para capturar volume sem degradar o preço público.",
    "Percepção de valor":
      "Explora como os revendedores avaliam a proposta de valor apresentada e quais elementos geram mais interesse ou resistência.\n\nA possibilidade de atrair frotistas sem impactar o preço da bomba é o ponto de maior interesse. O modelo de contratos com volume mínimo garantido reduz o risco percebido.\n\nHá resistência pontual à adoção de tecnologia entre operadores mais tradicionais, mas a maioria reconhece que a digitalização é inevitável para manter competitividade.",
    "Disposição para adoção":
      "Avalia a prontidão dos donos de posto para adotar a solução e os principais gatilhos de decisão.\n\nA maioria dos entrevistados adotaria a solução se houvesse um período de teste sem compromisso. O fator decisivo é a comprovação de ROI nos primeiros 90 dias.\n\nRevendedores com mais de um posto demonstram maior urgência na adoção, pois enfrentam dificuldades de padronização de preços entre unidades.",
  },
  sintese_perguntas: [
    { bloco: "Validação de dores", pergunta: "Quais são as maiores dificuldades na gestão de preços hoje?", sintese: "5 de 5 citam a oscilação de movimento como principal dificuldade. A falta de previsibilidade impede planejamento de estoque e caixa." },
    { bloco: "Validação de dores", pergunta: "Como a guerra de preços impacta seu negócio?", sintese: "4 de 5 consideram a guerra de preços uma armadilha que corrói margens. Apenas 1 vê como estratégia válida de curto prazo." },
    { bloco: "Validação de dores", pergunta: "Você já tentou fechar contratos diretos com frotas?", sintese: "3 de 5 tentaram sem sucesso. A falta de garantias jurídicas e de volume mínimo é o principal entrave." },
    { bloco: "Percepção de valor", pergunta: "O que mais te interessa na proposta apresentada?", sintese: "A separação entre preço de pista e preço de atacado é unanimemente o ponto de maior interesse (5/5)." },
    { bloco: "Percepção de valor", pergunta: "Quais resistências você teria para adotar essa solução?", sintese: "2 de 5 citam dificuldade com tecnologia. 3 de 5 querem ver resultados antes de investir tempo na implementação." },
    { bloco: "Percepção de valor", pergunta: "Como a digitalização impacta seu dia a dia?", sintese: "4 de 5 reconhecem a digitalização como inevitável. Automação de relatórios e controle de estoque são os benefícios mais citados." },
    { bloco: "Disposição para adoção", pergunta: "Em que condições você adotaria a solução?", sintese: "5 de 5 exigem período de teste. ROI comprovado em 90 dias é o gatilho decisivo para contratação definitiva." },
    { bloco: "Disposição para adoção", pergunta: "Qual o investimento máximo que consideraria justo?", sintese: "A maioria aceita até R$500/mês se houver retorno comprovado. 2 de 5 preferem modelo baseado em comissão sobre volume." },
    { bloco: "Disposição para adoção", pergunta: "Você recomendaria a solução para outros revendedores?", sintese: "4 de 5 recomendariam após ver resultados. Rede de indicação entre revendedores é forte e pode acelerar a adoção." },
  ],
  personas: [
    {
      persona_id: "mock-p-001",
      nome: "Maria Silva",
      info: { genero: "Feminino", idade: 32, ocupacao: "Designer Grafico", cidade: "Rio de Janeiro" },
      respostas: [
        { bloco: "Comportamento Digital", pergunta: "Qual dispositivo voce mais usa para compras online?", resposta: "Uso o celular para tudo. E mais pratico, posso comprar do sofa, do metro... Tenho os apps da Shopee, Amazon e Mercado Livre instalados. Notebook so para trabalho mesmo." },
        { bloco: "Comportamento Digital", pergunta: "Quais redes sociais influenciam suas compras?", resposta: "Instagram, sem duvida. Vejo um produto nos stories de alguem que sigo e ja quero. TikTok tambem, aqueles videos de 'achados' me fazem comprar coisas que nem sabia que precisava." },
        { bloco: "Comportamento Digital", pergunta: "Com que frequencia voce compra online?", resposta: "Umas 3 a 4 vezes por mes, facil. Na Black Friday entao, perco a conta. Costumo deixar coisas no carrinho e esperar promoção." },
        { bloco: "Habitos de Pagamento", pergunta: "Qual seu metodo de pagamento preferido?", resposta: "Pix para coisas pequenas, ate uns 200 reais. Acima disso, parcelo no cartao. Nunca uso boleto, acho muito lento." },
        { bloco: "Habitos de Pagamento", pergunta: "Voce usa carteiras digitais?", resposta: "Sim, uso Google Pay no dia a dia. PicPay tambem quando tem cashback. Facilita muito nao ter que ficar digitando numero de cartao." },
        { bloco: "Habitos de Pagamento", pergunta: "Parcelamento influencia sua decisao de compra?", resposta: "Com certeza! Se nao tem parcela sem juros, eu penso duas vezes. Acima de 300 reais eu quero pelo menos 3x sem juros." },
        { bloco: "Confianca e Seguranca", pergunta: "O que te faz confiar em uma loja online?", resposta: "Primeiro olho as avaliacoes, se tem muita gente reclamando eu saio fora. Reclame Aqui e meu melhor amigo. Se esta no Mercado Livre ou Amazon, ja confio mais." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce ja teve problemas com compras online?", resposta: "Ja sim, uma vez comprei um vestido que nunca chegou. Tive que abrir disputa no Mercado Livre. Demorou, mas recebi o reembolso." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce se preocupa com seus dados pessoais ao comprar online?", resposta: "Me preocupo bastante. Nunca salvo meu cartao em site nenhum. Prefiro digitar toda vez. Ja tive cartao clonado uma vez, fiquei traumatizada." },
      ],
    },
    {
      persona_id: "mock-p-002",
      nome: "Joao Santos",
      info: { genero: "Masculino", idade: 45, ocupacao: "Gerente Comercial", cidade: "Sao Paulo" },
      respostas: [
        { bloco: "Comportamento Digital", pergunta: "Qual dispositivo voce mais usa para compras online?", resposta: "Notebook, principalmente. Gosto de ver as coisas numa tela maior, comparar precos com calma. Celular uso mais pra pesquisar rapidamente." },
        { bloco: "Comportamento Digital", pergunta: "Quais redes sociais influenciam suas compras?", resposta: "Instagram as vezes, quando vejo algum anuncio relevante. Mas confesso que compro mais por necessidade do que por influencia de rede social." },
        { bloco: "Comportamento Digital", pergunta: "Com que frequencia voce compra online?", resposta: "Umas 2 vezes por mes. Sou mais contido, so compro o que realmente preciso. Na Black Friday compro mais, claro." },
        { bloco: "Habitos de Pagamento", pergunta: "Qual seu metodo de pagamento preferido?", resposta: "Cartao de credito, sempre. Acumulo milhas e tenho controle pelo app do banco. Pix uso as vezes quando tem desconto bom." },
        { bloco: "Habitos de Pagamento", pergunta: "Voce usa carteiras digitais?", resposta: "Nao muito. Tenho o Samsung Pay no celular mas quase nao uso. Prefiro o cartao fisico mesmo, questao de habito." },
        { bloco: "Habitos de Pagamento", pergunta: "Parcelamento influencia sua decisao de compra?", resposta: "Sim, principalmente pra eletronicos. Se consigo parcelar em 10x sem juros, compro na hora. A vista so se tiver um bom desconto." },
        { bloco: "Confianca e Seguranca", pergunta: "O que te faz confiar em uma loja online?", resposta: "A reputacao da marca. Compro muito na Amazon e Magazine Luiza. Sites desconhecidos eu pesquiso bastante antes, olho o CNPJ, Reclame Aqui." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce ja teve problemas com compras online?", resposta: "Uma vez recebi um produto diferente do anunciado. Resolvi pelo SAC, mas demorou 15 dias. Desde entao so compro de lojas grandes." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce se preocupa com seus dados pessoais ao comprar online?", resposta: "Me preocupo sim. Uso cartao virtual pra compras online, nunca o cartao fisico. Meu banco permite criar cartoes temporarios, uso bastante." },
      ],
    },
    {
      persona_id: "mock-p-003",
      nome: "Ana Oliveira",
      info: { genero: "Feminino", idade: 23, ocupacao: "Estudante de Publicidade", cidade: "Belo Horizonte" },
      respostas: [
        { bloco: "Comportamento Digital", pergunta: "Qual dispositivo voce mais usa para compras online?", resposta: "Celular, 100%. Compro ate no onibus voltando da faculdade. Os apps sao super praticos, da pra fazer tudo em dois minutos." },
        { bloco: "Comportamento Digital", pergunta: "Quais redes sociais influenciam suas compras?", resposta: "TikTok demais! Aqueles videos de review e haul me pegam facil. Instagram tambem, principalmente os stories de influenciadoras que eu sigo." },
        { bloco: "Comportamento Digital", pergunta: "Com que frequencia voce compra online?", resposta: "Umas 5 vezes por mes, facil. Shopee e minha perdição, tem coisa barata demais. Mas tambem compro muito em brechó online." },
        { bloco: "Habitos de Pagamento", pergunta: "Qual seu metodo de pagamento preferido?", resposta: "Pix, sempre. E instantaneo e as vezes tem desconto. Quando nao tenho saldo, uso o cartao da mae (com permissao, claro)." },
        { bloco: "Habitos de Pagamento", pergunta: "Voce usa carteiras digitais?", resposta: "Sim! PicPay e meu queridinho, uso pra tudo. Google Pay tambem. Acho muito mais pratico que ficar andando com cartao." },
        { bloco: "Habitos de Pagamento", pergunta: "Parcelamento influencia sua decisao de compra?", resposta: "Sim, porque como estudante meu orcamento e apertado. Se nao parcela, as vezes desisto. Mas tento nao me endividar muito." },
        { bloco: "Confianca e Seguranca", pergunta: "O que te faz confiar em uma loja online?", resposta: "Indicacao de amigas e reviews no TikTok. Se vejo muita gente comprando e elogiando, eu confio. Mas tambem olho avaliacoes no proprio site." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce ja teve problemas com compras online?", resposta: "Ja sim, comprei uma blusa na Shein que veio totalmente diferente da foto. Mas o reembolso foi rapido. Faz parte do risco." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce se preocupa com seus dados pessoais ao comprar online?", resposta: "Devia me preocupar mais... Confesso que salvo meu cartao em varios sites por preguica. Mas depois de um susto com clonagem, estou tentando mudar." },
      ],
    },
    {
      persona_id: "mock-p-004",
      nome: "Carlos Mendes",
      info: { genero: "Masculino", idade: 58, ocupacao: "Professor Universitario", cidade: "Curitiba" },
      respostas: [
        { bloco: "Comportamento Digital", pergunta: "Qual dispositivo voce mais usa para compras online?", resposta: "Computador, sem duvida. No celular acho tudo muito pequeno, nao consigo ver os detalhes dos produtos direito. Prefiro a tela grande." },
        { bloco: "Comportamento Digital", pergunta: "Quais redes sociais influenciam suas compras?", resposta: "Nenhuma diretamente. Compro por necessidade. As vezes vejo algo no YouTube quando assisto reviews de livros ou equipamentos, mas e raro." },
        { bloco: "Comportamento Digital", pergunta: "Com que frequencia voce compra online?", resposta: "Uma ou duas vezes por mes, no maximo. Sou bem seletivo. Compro muitos livros na Amazon e material de papelaria." },
        { bloco: "Habitos de Pagamento", pergunta: "Qual seu metodo de pagamento preferido?", resposta: "Cartao de credito para ter a protecao. Pix uso as vezes quando tem desconto bom. Boleto ainda uso para compras grandes, gosto do comprovante." },
        { bloco: "Habitos de Pagamento", pergunta: "Voce usa carteiras digitais?", resposta: "Nao. Nao confio muito nessas tecnologias. Prefiro o metodo tradicional, cartao fisico e senha. Pode ser velho, mas me sinto mais seguro." },
        { bloco: "Habitos de Pagamento", pergunta: "Parcelamento influencia sua decisao de compra?", resposta: "Para compras grandes sim. Comprei meu notebook em 12x sem juros. Mas no dia a dia prefiro pagar a vista, nao gosto de divida." },
        { bloco: "Confianca e Seguranca", pergunta: "O que te faz confiar em uma loja online?", resposta: "Reputacao e tempo de mercado. So compro de lojas conhecidas — Amazon, Livraria Cultura, Magazine Luiza. Nunca compro de site que nunca ouvi falar." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce ja teve problemas com compras online?", resposta: "Uma vez um livro chegou danificado. A Amazon trocou sem problema. Mas tenho colegas que ja foram vitimas de golpe em sites falsos." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce se preocupa com seus dados pessoais ao comprar online?", resposta: "Muito. Nunca salvo dados de cartao. Uso um email separado so para compras. E verifico o cadeado do HTTPS antes de colocar qualquer dado." },
      ],
    },
    {
      persona_id: "mock-p-005",
      nome: "Fernanda Costa",
      info: { genero: "Feminino", idade: 38, ocupacao: "Empreendedora", cidade: "Salvador" },
      respostas: [
        { bloco: "Comportamento Digital", pergunta: "Qual dispositivo voce mais usa para compras online?", resposta: "Celular na maioria das vezes, por praticidade. Mas quando e algo caro, abro no notebook pra ver melhor as especificacoes e comparar." },
        { bloco: "Comportamento Digital", pergunta: "Quais redes sociais influenciam suas compras?", resposta: "Instagram e YouTube. No Instagram descubro produtos novos, no YouTube vejo reviews detalhados antes de decidir. Para o meu negocio, tambem compro insumos que vejo em grupos de Facebook." },
        { bloco: "Comportamento Digital", pergunta: "Com que frequencia voce compra online?", resposta: "Bastante, umas 4-5 vezes por mes. Misturo compras pessoais com compras pro meu negocio. Marketplace e essencial pra mim." },
        { bloco: "Habitos de Pagamento", pergunta: "Qual seu metodo de pagamento preferido?", resposta: "Pix para PJ e fornecedores. Cartao de credito para compras pessoais, porque consigo controlar melhor o fluxo de caixa separando as coisas." },
        { bloco: "Habitos de Pagamento", pergunta: "Voce usa carteiras digitais?", resposta: "Sim, Google Pay e Mercado Pago. Como empreendedora, o Mercado Pago e essencial pra receber e pagar. Google Pay uso no dia a dia." },
        { bloco: "Habitos de Pagamento", pergunta: "Parcelamento influencia sua decisao de compra?", resposta: "Muito! Principalmente para equipamentos do meu negocio. Se consigo 10x sem juros, nao penso duas vezes. Fluxo de caixa agradece." },
        { bloco: "Confianca e Seguranca", pergunta: "O que te faz confiar em uma loja online?", resposta: "Avaliacoes de outros compradores e Reclame Aqui. Para fornecedores novos, peco referencia em grupos de empreendedores no WhatsApp. Confianca se constroi." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce ja teve problemas com compras online?", resposta: "Ja tive atraso grave num fornecedor da China, quase prejudicou meu negocio. Desde entao tenho sempre um fornecedor backup. Na vida pessoal, nunca tive problema serio." },
        { bloco: "Confianca e Seguranca", pergunta: "Voce se preocupa com seus dados pessoais ao comprar online?", resposta: "Muito, especialmente os dados da empresa. Uso cartao virtual pra tudo. Tenho autenticacao em duas etapas em todos os apps de pagamento. Ja tive CNPJ usado indevidamente, aprendi a ser cautelosa." },
      ],
    },
  ],
};
