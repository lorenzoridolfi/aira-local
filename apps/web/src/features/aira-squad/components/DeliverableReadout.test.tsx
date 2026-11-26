import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { OpportunityCommitteeData, ReadoutData } from "../lib/squad-engine";
import { DeliverableReadout } from "./DeliverableReadout";

/* O chip de fonte (`SourceChips`) busca a slice com o token e o cliente selecionado; o
   `AuthProvider` real chama `/auth/refresh`, então a suíte o substitui (convenção). */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const M = "não disponível";

function makeData(overrides: Partial<ReadoutData> = {}): ReadoutData {
  return {
    meta: {
      squad: "Innovation Squad",
      question: "Como reduzir o desperdício?",
      orchestrator: "Orquestrador",
      date: "23 de junho de 2026",
      members: [{ name: "Pesquisador de Design", lens: "p1" }],
    },
    titulo: "Desperdício em supermercados",
    problem_statement_hmw: "Como podemos reduzir o descarte?",
    sintese: {
      concordancias: "Sinalização **muda** o comportamento.",
      divergencias: "Desconto vs acúmulo.",
      pontos_cegos: "Percepção de validade.",
      nome_da_recomendacao: "Sinalização com desconto",
      descricao_recomendacao: "Placas com desconto em perecíveis.",
      racional: "Simples e escalável.",
      criterios_sucesso: "Redução de 20%.",
      primeira_acao: "Piloto em 1 loja.",
    },
    decisao: {
      criterios: [{ nome: "Redução", peso: 3 }],
      ranking: [{ ideia: "Sinalização com desconto", score: 42, vencedora: true }],
      matriz: [{ ideia: "Sinalização com desconto", vencedora: true, celulas: [5], total: 42 }],
    },
    bastidores: {
      resumo_problem_definition: "Perecíveis vencem antes da venda.",
      ideias_por_participante: [{ nome: "Pesquisador de Design", ideias: ["Sinalização"] }],
      critica_resumida: M,
      resumo_decisao: M,
    },
    plano: {
      hipotese_central: "Desconto visível aumenta a compra.",
      formato_teste: M,
      com_quem: M,
      o_que_medir: M,
      responsaveis: [],
      recursos: [],
      riscos_adocao: [],
    },
    ...overrides,
  };
}

describe("DeliverableReadout", () => {
  // O despachante carrega o readout da receita via React.lazy — a primeira
  // asserção de cada teste é um findBy* (espera o chunk montar).
  it("renderiza o título, as abas disponíveis e a recomendação (default)", async () => {
    render(<DeliverableReadout data={makeData()} />);
    // Teto de 15s, e não os 5s de antes: os 5s foram calibrados em máquina
    // QUENTE. Na primeira execução do dia (cache do Vite frio) a suíte roda em
    // ~168s contra ~24s na segunda, e 2 de 779 testes reprovavam só por isso —
    // vermelho que faz caçar um defeito inexistente, e justamente no cenário da
    // feira: a primeira execução antes de abrir a porta.
    //
    // findBy* resolve assim que o elemento aparece, então o teto maior não custa
    // nada com a máquina quente; ele só adia o relatório de uma falha real.
    expect(
      await screen.findByText("Desperdício em supermercados", {}, { timeout: 15000 }),
    ).toBeInTheDocument();
    // navbar de abas — só as que têm conteúdo
    expect(screen.getByRole("tab", { name: "Recomendação" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Ideias" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Priorização" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Plano de ação" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bastidores" })).toBeInTheDocument();
    // a aba recomendação é a default — mostra o conceito recomendado
    expect(screen.getByText("Conceito recomendado")).toBeInTheDocument();
    expect(screen.getByText("Sinalização com desconto")).toBeInTheDocument();
  });

  it("esconde abas sem conteúdo", async () => {
    const data = makeData({
      // sem membros: a aba Bastidores só sobrevive por resumos OU lentes
      meta: {
        squad: "Innovation Squad",
        question: "Como reduzir o desperdício?",
        orchestrator: "Orquestrador",
        date: "23 de junho de 2026",
        members: [],
      },
      bastidores: {
        resumo_problem_definition: M,
        ideias_por_participante: [],
        critica_resumida: M,
        resumo_decisao: M,
      },
    });
    render(<DeliverableReadout data={data} />);
    expect(await screen.findByRole("tab", { name: "Recomendação" })).toBeInTheDocument();
    // sem ideias_por_participante nem bastidores (nem lentes) → essas abas somem
    expect(screen.queryByRole("tab", { name: "Ideias" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Bastidores" })).toBeNull();
  });

  it("mostra o estado vazio quando o data não tem conteúdo estruturado", async () => {
    const empty: ReadoutData = {
      meta: { squad: M, question: "Q?", orchestrator: M, date: M, members: [] },
      titulo: M,
      problem_statement_hmw: M,
      sintese: {
        concordancias: M,
        divergencias: M,
        pontos_cegos: M,
        nome_da_recomendacao: M,
        descricao_recomendacao: M,
        racional: M,
        criterios_sucesso: M,
        primeira_acao: M,
      },
      decisao: { criterios: [], ranking: [], matriz: []},
      bastidores: {
        resumo_problem_definition: M,
        ideias_por_participante: [],
        critica_resumida: M,
        resumo_decisao: M,
      },
      plano: {
        hipotese_central: M,
        formato_teste: M,
        com_quem: M,
        o_que_medir: M,
        responsaveis: [],
        recursos: [],
        riscos_adocao: [],
      },
    };
    render(<DeliverableReadout data={empty} />);
    expect(await screen.findByText("Entregável sem conteúdo estruturado")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("não carrega o aviso de painel degradado: ele é da tela, não do documento", async () => {
    render(<DeliverableReadout data={makeData()} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    // o aviso virou alerta dispensável no canvas (SquadSessionCanvas), fora do
    // entregável — senão ia junto no PDF/markdown exportado
    expect(screen.queryByText(/Painel parcial/)).toBeNull();
  });
});

const committeeData: OpportunityCommitteeData = {
  meta: {
    // Nome de exibição, já resolvido pelo CanvasView a partir do `squad_slug`.
    squad: "Ranking de oportunidades",
    question: "Onde investir em crédito para PMEs?",
    orchestrator: "Orquestrador",
    date: "29 de junho de 2026",
    members: [{ name: "Especialista de Setor Financeiro", lens: "p1" }],
  },
  titulo: "Crédito para PMEs no Open Finance",
  brief: {
    desafio_qualificado: "Capturar o white space de crédito para PMEs via Open Finance.",
    contexto_de_mercado: "Incumbentes lentos; Open Finance abre dados de fluxo.",
    criterios_sucesso: ["Inadimplência < 5%"],
    restricoes_criticas: ["Licença SCD do BCB"],
  },
  conceitos: [
    {
      nome: "Crédito por recebíveis",
      // Tag de proveniência de propósito: a tela tem de higienizar no render.
      conceito: "Antecipação com dados de fluxo [fonte: setor-financeiro/x.md].",
      justificativa: "Menor risco com dado real [premissa: adesão estável].",
      maturidade: "Validável",
      sizing: "TAM R$ 40bi",
      proximo_passo: "Piloto com 50 PMEs.",
      score: 48,
      rank: 1,
      impacto: 78,
      esforco: 62,
      lentes: { setorial: 5, cliente: 4, crescimento: 4, viabilidade: 3, parceria: 4, regulatoria: 2 },
      parceiro_sugerido: "BaaS X — white label",
    },
  ],
  decisao: {
    criterios: [{ nome: "Ajuste setorial", peso: 3 }],
    ranking: [{ ideia: "Crédito por recebíveis", score: 48, vencedora: true, impacto: 78, esforco: 62 }],
    matriz: [{ ideia: "Crédito por recebíveis", vencedora: true, celulas: [5], total: 48 }],
    eliminados: [{ conceito: "Distribuição fora do app", motivo: "perda de controle de consentimento" }],
  },
  riscos: {
    por_conceito: [
      {
        conceito: "Crédito por recebíveis",
        regulatorio: "Exige licença SCD.",
        mercado: "Incumbente copia em 18 meses.",
        tecnico: "Integração Open Finance.",
        nivel: "medio",
        mitigacao: "Parceria com BaaS.",
      },
      {
        // Conceito eliminado pelo validator: tem risco registrado mas não está
        // no mapa — a tela renderiza no bloco de órfãos, nunca some.
        conceito: "Distribuição fora do app",
        regulatorio: "Consentimento fora do canal próprio.",
        mercado: "não disponível",
        tecnico: "não disponível",
        nivel: "alto",
        mitigacao: "não disponível",
      },
    ],
    premissas_criticas: ["Adesão Open Finance acima de 30%"],
  },
  recomendacao: {
    principal: "Avançar com crédito por recebíveis.",
    racional: "Melhor risco-retorno com dado real.",
    // Prefixo de cluster de propósito (sessão antiga): o join usa conceptKey.
    recomendados: [{ conceito: "G1, Crédito por recebíveis", condicao: "Sob parceria BaaS" }],
    descartados: [],
    plano_de_acao: [{
      oportunidade: "Crédito por recebíveis",
      acao: "Fechar parceria BaaS",
      responsavel: "Diretoria de Produtos PJ",
      parceiro: "BaaS X",
      prazo: "90 dias",
      investimento: "Médio",
    }],
  },
  bastidores: {
    leitura_setorial: "Open Finance maduro.",
    voz_cliente: "PMEs penam com recebíveis.",
    inventario_conceitos: "não disponível",
    pressao: "não disponível",
    viabilidade: "não disponível",
    parcerias: "Mapeados BaaS e insurtechs como parceiros de distribuição.",
  },
  verificacao: {
    veredito: "pass-com-ressalvas",
    dimensoes: [{ dimensao: "Aderência ao desafio", status: "ok", observacao: "Cobre o brief." }],
    itens: [],
    ok: true,
  },
};

describe("DeliverableReadout — opportunity-committee", () => {
  it("despacha o Comitê de oportunidades (não a ideação) pela forma do data", async () => {
    render(<DeliverableReadout data={committeeData} />);
    // Sem kicker: o nome do squad aparece UMA vez, na meta line, junto da
    // contagem de experts.
    expect(await screen.findAllByText("Ranking de oportunidades")).toHaveLength(1);
    expect(screen.getByText(/1 expert/)).toBeInTheDocument();
    expect(screen.getByText("Crédito para PMEs no Open Finance")).toBeInTheDocument();
    // abas próprias do comitê (3 seções, decisão-primeiro)
    expect(screen.getByRole("tab", { name: "Mapa de oportunidades" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Processo" })).toBeInTheDocument();
    // Riscos deixou de ser aba: os riscos aninham por oportunidade na Recomendação
    expect(screen.queryByRole("tab", { name: "Riscos" })).toBeNull();
    // não deve cair no readout da ideação ("Síntese" só existe lá)
    expect(screen.queryByRole("tab", { name: "Síntese" })).toBeNull();
  });

  it("ordem das abas: decisão → evidência → contexto/método", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    // A ordem é contrato de leitura (e, no modo print, a ordem dos capítulos do
    // PDF): o veredito com os riscos abre; a evidência sustenta; o método fecha.
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Recomendação",
      "Mapa de oportunidades",
      "Processo",
    ]);
  });

  it("aba default: veredito, plano de ação e riscos por oportunidade juntos", async () => {
    render(<DeliverableReadout data={committeeData} />);
    // Recomendação é a primeira aba e a ativa: hero e racional visíveis sem
    // nenhuma interação (leitura de totem).
    expect(await screen.findByRole("tab", { name: "Recomendação" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // sem rótulo acima do veredito: a aba já se chama Recomendação
    expect(screen.queryByText("Recomendação do comitê")).toBeNull();
    expect(screen.getByText("Avançar com crédito por recebíveis.")).toBeInTheDocument();
    expect(screen.getByText("Melhor risco-retorno com dado real.")).toBeInTheDocument();
    // a cauda executiva vive na MESMA aba: o descarte (vazio neste fixture) e a
    // tabela do plano, que é seção própria ("Oportunidade de parceria"). O que
    // avança não ganha card próprio desde 2026-08-12 — sai no veredito acima e
    // na tabela abaixo.
    expect(screen.queryByText("Avançar")).toBeNull();
    expect(screen.queryByText("Sob parceria BaaS", { exact: false })).toBeNull();
    expect(screen.queryByText("Próximos passos")).toBeNull();
    expect(screen.getByText("Oportunidade de parceria")).toBeInTheDocument();
    expect(screen.getByText("Fechar parceria BaaS")).toBeInTheDocument();
    // e os riscos aninhados por oportunidade — recomendação sem risco à vista
    // é suporte a decisão incompleto
    expect(
      screen.getByText("Riscos e restrições regulatórias por oportunidade"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Exige licença SCD/)).toBeInTheDocument();
    // sessão antiga: sem primeira_acao/criterio_de_sucesso, os blocos somem
    expect(screen.queryByText("Primeira ação")).toBeNull();
    expect(screen.queryByText("Critério de sucesso")).toBeNull();
  });

  it("primeira ação e critério de sucesso rendem em destaque na Recomendação", async () => {
    render(
      <DeliverableReadout
        data={{
          ...committeeData,
          recomendacao: {
            ...committeeData.recomendacao,
            primeira_acao: {
              acao: "Fechar a parceria BaaS e ativar o piloto na base consentida.",
              responsavel: "Diretoria de Produtos PJ",
              recursos: "Base de consentimentos Open Finance já ativa",
            },
            criterio_de_sucesso: {
              hipotese: "A antecipação por recebíveis converte melhor que o crédito padrão.",
              o_que_medir: "conversão sobre PMEs elegíveis acionadas",
              comparado_a: "a esteira de crédito atual no mesmo público",
              direcao: "maior, sem elevar inadimplência",
            },
          },
        }}
      />,
    );
    await screen.findByRole("tab", { name: "Recomendação" });
    expect(screen.getByText("Primeira ação")).toBeInTheDocument();
    expect(
      screen.getByText("Fechar a parceria BaaS e ativar o piloto na base consentida."),
    ).toBeInTheDocument();
    // também aparece na tabela do plano; o que importa é existir no bloco novo
    expect(screen.getAllByText(/Diretoria de Produtos PJ/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Critério de sucesso")).toBeInTheDocument();
    expect(screen.getByText(/conversão sobre PMEs elegíveis acionadas/)).toBeInTheDocument();
    expect(screen.getByText(/maior, sem elevar inadimplência/)).toBeInTheDocument();
  });

  it("o card de risco casa com a oportunidade mesmo com prefixo de cluster na recomendação", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    // recomendados[] diz "G1, Crédito por recebíveis"; o join usa conceptKey e
    // o card do conceito ganha o badge "Recomendada" mesmo assim.
    expect(screen.getByText("Recomendada")).toBeInTheDocument();
    // o nível vira badge normalizado (motor escreve "medio"/"médio")
    expect(screen.getByText("Risco médio")).toBeInTheDocument();
  });

  it("risco de conceito eliminado não some: bloco de descartados antes da priorização", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    // "Distribuição fora do app" foi eliminado pelo validator: não está em
    // conceitos[], mas o risco registrado dele rende em bloco próprio.
    expect(
      screen.getByText("Riscos de conceitos descartados antes da priorização"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Consentimento fora do canal próprio/)).toBeInTheDocument();
  });

  it("plano de ação sem as colunas de prazo e investimento", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    // Decisão de lastro (2026-08-05): a sessão não produz base para prazo nem
    // investimento. A fixture ainda os traz (sessão antiga persistida) — a tela
    // tem de ignorá-los, e este teste é o que impede a volta silenciosa.
    expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Oportunidade",
      "Ação",
      "Responsável",
      "Parceiro",
    ]);
    expect(screen.queryByText("90 dias")).toBeNull();
  });

  it("cabeçalho sem o desafio: o enquadramento vive na aba Processo", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    expect(screen.queryByText(/Desafio original:/)).toBeNull();
    // o desafio qualificado não abre o documento — e desde 2026-08-12 não sai em
    // lugar nenhum da tela: o "Como podemos" da aba Processo já é o
    // reenquadramento, e o card repetia a mesma coisa em prosa longa
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    expect(screen.queryByText(/Capturar o white space/)).toBeNull();
  });

  it("o 'Como podemos' aparece em destaque, não escondido em accordion", async () => {
    const hmw = "Como podemos antecipar recebíveis sem assumir risco de crédito?";
    render(
      <DeliverableReadout
        data={{ ...committeeData, brief: { ...committeeData.brief, como_podemos: hmw } }}
      />,
    );
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    const frase = screen.getByText(hmw);
    expect(frase).toBeInTheDocument();
    // é o reenquadramento do desafio: fica visível, fora de card colapsável
    expect(frase.closest("[aria-expanded]")).toBeNull();
    // o filete da esquerda é accent/30 (decisão do Edu, 2026-08-12): era
    // primary/50, que competia em peso com o próprio texto que ele marca
    expect(frase).toHaveClass("border-l-2", "border-accent/30");
  });

  it("reenquadramento do desafio vira cards accordion na aba Processo", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    expect(screen.getByText("Reenquadramento do desafio")).toBeInTheDocument();
    // os 3 blocos do brief, cada um num card colapsável (fechado por padrão).
    // "Desafio qualificado" saiu em 2026-08-12: repetia o "Como podemos" logo
    // acima. O fixture ainda TRAZ o campo — é isso que faz a asserção valer.
    expect(committeeData.brief.desafio_qualificado).toBeTruthy();
    expect(screen.queryByText("Desafio qualificado")).toBeNull();
    for (const titulo of ["Contexto de mercado", "Critérios de sucesso", "Restrições críticas"]) {
      expect(screen.getByText(titulo)).toBeInTheDocument();
    }
    const painel = screen.getByRole("tabpanel");
    const cards = Array.from(painel.querySelectorAll("[aria-expanded]"));
    expect(cards.length).toBeGreaterThanOrEqual(3);
    expect(cards.every((c) => c.getAttribute("aria-expanded") === "false")).toBe(true);
  });

  it("o card de contexto abre no clique e revela o texto completo", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    const card = screen.getByText("Contexto de mercado").closest("[aria-expanded]");
    expect(card).not.toBeNull();
    fireEvent.click(card!);
    expect(card).toHaveAttribute("aria-expanded", "true");
    // aberto: o texto sai do preview clampado e vira o markdown completo
    expect(screen.getByText(/Incumbentes lentos/)).not.toHaveClass("line-clamp-2");
  });

  it("Mapa de oportunidades: matriz, síntese do conceito, lentes e parceiro sugerido", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mapa de oportunidades" }), { button: 0 });
    // O slot da priorização mora AQUI desde 2026-08-12 (veio do Processo, no
    // lugar do ranking em barras, que saiu). Neste fixture a matriz tem UMA
    // linha, abaixo do mínimo de `matrixSubstantial`, então o slot degrada para
    // os critérios em chips — é a forma degradada que este arquivo cobre; a
    // grade cheia é exercitada em OpportunityCommitteeReadout.test.tsx.
    expect(screen.getByText("Critérios de priorização")).toBeInTheDocument();
    expect(screen.queryByText("Ranking dos conceitos")).toBeNull();
    // a síntese do conceito (campo `conceito` do motor) renderiza no card —
    // o campo `descricao` que o front lia antes nunca existiu no schema
    expect(screen.getByText(/Antecipação com dados de fluxo/)).toBeInTheDocument();
    // aberto, o card revela as 6 lentes (Setorial por último) e o parceiro
    // (o nome também aparece no ranking/scatter — o h3 é o do card)
    const card = screen
      .getByRole("heading", { level: 3, name: "Crédito por recebíveis" })
      .closest("[aria-expanded]");
    fireEvent.click(card!);
    // O ":" fecha o rótulo — os chips de lente passaram a ser `MetricChip`, e
    // era só a lente que rendia "Cliente 4" onde o resto do card já dizia
    // "Impacto: 4". O que este teste trava é a ORDEM (as 5 do briefing, Setorial
    // como extensão declarada por último), não a pontuação.
    const chips = screen.getAllByText(
      /^(Cliente|Crescimento|Viabilidade|Parceria|Regulatória|Setorial):$/,
    );
    expect(chips.map((c) => c.textContent)).toEqual([
      "Cliente:",
      "Crescimento:",
      "Viabilidade:",
      "Parceria:",
      "Regulatória:",
      "Setorial:",
    ]);
    expect(screen.getByText("BaaS X — white label")).toBeInTheDocument();
  });

  it("higiene de proveniência no render: [fonte:] sai, [premissa:] vira chip", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mapa de oportunidades" }), { button: 0 });
    // a tag de fonte é caminho interno com cara de debug — some do render
    expect(screen.queryByText(/\[fonte:/)).toBeNull();
    expect(screen.getByText(/Antecipação com dados de fluxo\./)).toBeInTheDocument();
    /* A premissa tem valor (declarar o que não se sabe), mas inline no meio da
       frase ela desmanchava a leitura — desde 2026-08-19 vira PremissaChip, na
       mesma gramática do chip de fonte, e o texto integral mora no popover. O
       parêntese "(premissa: X)" segue vivo só no papel e no export .md. */
    const card = screen
      .getByRole("heading", { level: 3, name: "Crédito por recebíveis" })
      .closest("[aria-expanded]");
    fireEvent.click(card!);
    expect(screen.queryByText(/\[premissa:/)).toBeNull();
    expect(screen.queryByText(/\(premissa:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Premissa deste trecho/ }));
    expect(screen.getByText("adesão estável")).toBeInTheDocument();
    expect(screen.getByText(/Não há fonte no acervo/)).toBeInTheDocument();
  });

  it("a tag vira CHIP no lugar dela, e não uma lista no fim do documento", async () => {
    /* A contrapartida da higiene acima: a tag sai do texto, mas a procedência
       não pode sair junto. Antes de 2026-08-12 ela reaparecia numa seção
       "Fontes consultadas" ao pé da aba, com o nome inteiro do documento em
       cada chip — longe da frase que sustentava, e larga o bastante para ler
       como despejo de debug. Agora o chip fica colado no trecho. */
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mapa de oportunidades" }), { button: 0 });

    // O card precisa estar ABERTO: fechado o texto vem clampado em duas linhas
    // e o chip não entra, porque apontaria a fonte de um trecho cortado.
    const card = screen
      .getByRole("heading", { level: 3, name: "Crédito por recebíveis" })
      .closest("[aria-expanded]");
    fireEvent.click(card!);

    const frase = screen.getByText(/Antecipação com dados de fluxo\./);
    expect(frase.querySelector("button[aria-label^='Fonte']")).not.toBeNull();

    expect(screen.queryByText("Fontes consultadas")).toBeNull();
  });

  it("eliminados pelo validator aparecem no Mapa, fora do ranking", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mapa de oportunidades" }), { button: 0 });
    expect(
      screen.getByText("Descartados por restrição regulatória (fora do mapa)"),
    ).toBeInTheDocument();
    expect(screen.getByText(/perda de controle de consentimento/)).toBeInTheDocument();
  });

  it("as premissas críticas moram na aba Processo", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    expect(screen.getByText("Premissas críticas declaradas")).toBeInTheDocument();
    expect(screen.getByText("Adesão Open Finance acima de 30%")).toBeInTheDocument();
  });

  it("o parecer do verificador não entra no entregável", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    // Telemetria de qualidade do motor, não conteúdo para quem lê a decisão —
    // some mesmo com `verificacao.ok` e veredito no data.
    expect(screen.queryByText("Verificação independente")).toBeNull();
    expect(screen.queryByText("Verificado com ressalvas")).toBeNull();
  });

  it("o percurso abre com os experts e traz cada fase num card fechado, incluindo parcerias", async () => {
    render(<DeliverableReadout data={committeeData} />);
    await screen.findByRole("tab", { name: "Recomendação" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Processo" }), { button: 0 });
    const painel = screen.getByRole("tabpanel");
    // Quem estava na sala vem ANTES dos resumos de fase: o processo só faz
    // sentido depois de saber quem o produziu. O card de parcerias existe —
    // o motor sempre produziu `bastidores.parcerias` e a tela o ignorava.
    const titulos = Array.from(painel.querySelectorAll("h3"), (h) => h.textContent);
    expect(titulos).toContain("Experts na sessão");
    expect(titulos.indexOf("Experts na sessão")).toBeLessThan(
      titulos.indexOf("Leitura setorial e contexto competitivo"),
    );
    expect(titulos).toContain("Mapeamento de parcerias e ecossistema");
    expect(
      screen.getByText(/Mapeados BaaS e insurtechs/),
    ).toBeInTheDocument();
  });
});

describe("DeliverableReadout — a forma que veio na sessão (26/10)", () => {
  it("desenha pelas abas de meta.forma, e não pelo layout da receita", async () => {
    const base = makeData();
    const data = {
      ...base,
      meta: {
        ...base.meta,
        forma: {
          cabecalho: "cabecalho-da-ideacao",
          abas: [
            { valor: "leitura", rotulo: "Leitura própria", modulos: ["recomendacao-da-ideacao"] },
            { valor: "plano", rotulo: "O plano", modulos: ["plano-de-teste"] },
          ],
          origem: "squad",
        },
      },
    } as unknown as ReadoutData;

    render(<DeliverableReadout data={data} />);

    expect(await screen.findByText("Desperdício em supermercados", {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Leitura própria" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "O plano" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Priorização" })).not.toBeInTheDocument();
  });
});
