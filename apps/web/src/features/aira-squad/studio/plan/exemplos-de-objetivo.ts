import type { ObjectiveChain, StudioSquad } from "../lib/studio-types";

/**
 * Exemplos do bloco 1 para o combo `Preencher exemplo`, que só existe em dev
 * (`IS_DEV`): preencher os cinco campos à mão a cada teste manual era o
 * pedágio para chegar ao `Sugerir squad` e aos blocos 2–5.
 *
 * Um por setor, para testar o `Sugerir squad` em domínios diferentes.
 * Escritos à mão porque nenhum squad do corpus (`studio-corpus.json`) traz
 * decisão.
 */
export type ExemploDeObjetivo = Pick<StudioSquad, "name" | "context"> &
  ObjectiveChain & {
    /** Chave do item no combo. */
    id: string;
    /** O rótulo do item no combo. */
    setor: string;
  };

export const EXEMPLOS_DE_OBJETIVO: readonly ExemploDeObjetivo[] = [
  {
    id: "marketing",
    setor: "Marketing",
    name: "Comitê de reposicionamento de marca",
    decision: "Reposicionar a marca para o público 25–34 anos ou manter o foco no público atual 45+",
    goal: "Rejuvenescer a base de clientes sem perder a receita dos clientes fiéis",
    truth: "Saber o quanto o público atual rejeita a nova linguagem, e quanto custa conquistar o jovem",
    context:
      "Marca nacional de cosméticos com 40 anos de mercado, forte em farmácias e venda direta. " +
      "A participação cai entre os mais jovens, que compram de marcas nativas digitais. " +
      "Use: share of wallet, awareness, CAC, persona. Evite: afirmar resultado de campanha sem teste.",
  },
  {
    id: "varejo",
    setor: "Varejo",
    name: "Squad de formato de loja de bairro",
    decision: "Abrir 30 lojas de proximidade em 2027 ou reformar os hipermercados existentes",
    goal: "Recuperar o crescimento de vendas em mesmas lojas nas capitais",
    truth: "Saber se o ticket médio da loja de bairro paga o aluguel e a ruptura de estoque menor",
    context:
      "Rede de supermercados regional com 80 lojas no Sudeste, 60% da receita em hipermercados. " +
      "O cliente compra menos por visita e mais vezes por semana; atacarejos pressionam o preço. " +
      "Use: vendas mesmas lojas, ticket médio, ruptura, sortimento. Evite: jargão de e-commerce.",
  },
  {
    id: "alimentos",
    setor: "Indústria de alimentos",
    name: "Comitê de linha plant-based",
    decision: "Lançar uma linha de proteína vegetal com marca própria ou licenciar uma marca existente",
    goal: "Entrar no mercado de alternativas à carne sem canibalizar a linha de embutidos",
    truth: "Saber se o consumidor flexitariano paga o preço premium, e se a fábrica atual produz sem contaminação cruzada",
    context:
      "Indústria de alimentos processados com marcas líderes em embutidos e congelados. " +
      "Regulação da Anvisa sobre rotulagem de análogos em discussão. " +
      "Use: flexitariano, sell-out, margem de contribuição, shelf life. Evite: alegações de saúde sem base.",
  },
  {
    id: "seguros",
    setor: "Seguros",
    name: "Squad de seguro auto por uso",
    decision: "Lançar seguro auto cobrado por quilômetro rodado para motoristas urbanos",
    goal: "Ganhar participação no público que dirige pouco e hoje não contrata seguro",
    truth: "Saber se a telemetria reduz a sinistralidade o bastante para o preço menor fechar a conta",
    context:
      "Seguradora de médio porte com carteira concentrada em auto tradicional, vendida por corretores. " +
      "A Susep abriu espaço para produtos por uso via sandbox regulatório. " +
      "Use: sinistralidade, prêmio, telemetria, corretor. Evite: prometer desconto sem cálculo atuarial.",
  },
  {
    id: "bancos",
    setor: "Bancos",
    name: "Comitê de lançamento do cartão PJ",
    decision: "Lançar ou não um cartão de crédito PJ para microempresas no 1º semestre",
    goal: "Crescer a base de clientes PJ com receita recorrente de tarifas e juros",
    truth: "Saber se a inadimplência esperada cabe na margem, e qual segmento de MEI atacar primeiro",
    context:
      "Banco médio brasileiro, forte em pessoa física e entrando em PJ. Concorre com bancos " +
      "digitais que isentam anuidade. Regulação do BCB sobre juros do rotativo em vigor. " +
      "Use: MEI, ticket médio, PDD, spread. Evite: jargão de startup e anglicismos.",
  },
  {
    id: "financas",
    setor: "Finanças",
    name: "Comitê de estrutura de capital",
    decision: "Financiar a expansão com emissão de debêntures ou com linha bancária de longo prazo",
    goal: "Financiar o plano de investimento de três anos sem comprometer o rating",
    truth: "Saber o custo total de cada alternativa no cenário de juros atual, e o efeito na alavancagem",
    context:
      "Empresa de capital aberto do setor de logística, com dívida líquida de 2,1x o EBITDA. " +
      "Selic em patamar alto e mercado de capitais seletivo. " +
      "Use: EBITDA, alavancagem, covenants, custo de capital. Evite: projeção de juros como certeza.",
  },
  {
    id: "agronegocio",
    setor: "Agronegócio",
    name: "Squad de crédito ao produtor",
    decision: "Oferecer barter (insumo pago em grão) aos produtores de soja do Matopiba",
    goal: "Aumentar a venda de insumos na nova fronteira agrícola com risco controlado",
    truth: "Saber se o risco de quebra de safra e de preço da soja cabe na margem do insumo",
    context:
      "Revenda de insumos agrícolas com 25 lojas no Centro-Oeste, expandindo para o Matopiba. " +
      "Produtores médios com pouco acesso a crédito rural bancário. " +
      "Use: barter, CPR, safra, hedge. Evite: generalizar o produtor do Sul para a fronteira.",
  },
  {
    id: "tecnologia",
    setor: "Tecnologia",
    name: "Comitê de modelo de preço do SaaS",
    decision: "Trocar o preço por usuário por preço por consumo no ERP em nuvem para PMEs",
    goal: "Reduzir o churn das PMEs pequenas e aumentar a receita das que crescem",
    truth: "Saber quanto da receita recorrente atual muda de faixa, e se o cliente entende a nova fatura",
    context:
      "Empresa brasileira de software de gestão, 12 mil clientes PME, receita recorrente mensal. " +
      "Concorrentes internacionais entraram com planos gratuitos de entrada. " +
      "Use: MRR, churn, LTV, expansão. Evite: benchmark americano sem ajuste ao mercado local.",
  },
  {
    id: "ecommerce",
    setor: "Vendas pela internet",
    name: "Squad de entrada em marketplace",
    decision: "Vender nos grandes marketplaces ou concentrar o investimento na loja virtual própria",
    goal: "Dobrar a venda online em dois anos mantendo a margem",
    truth: "Saber quanto da venda do marketplace é incremental, e quanto só migra da loja própria com comissão",
    context:
      "Marca de moda infantil com loja virtual própria e 15 lojas físicas. O frete e o custo de " +
      "mídia paga cresceram mais que a venda. " +
      "Use: GMV, comissão, conversão, frete. Evite: tratar o marketplace como canal sem custo.",
  },
];
