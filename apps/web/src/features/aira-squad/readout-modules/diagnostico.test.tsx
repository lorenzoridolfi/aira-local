/**
 * Os módulos do diagnóstico com proposta (02/10): a forma é reconhecida antes
 * da do comitê (as duas carregam `riscos` e `decisao`), o cabeçalho leva a
 * conta do documento, a fonte vira chip ao lado da frase, a oportunidade
 * recomendada ganha o crachá e o bloco sem dado some.
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { DiagnosticoPropostaData } from "../lib/squad-engine";
import { deepCleanRefs, deliverableKind } from "../lib/readout";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { Entrada } from "./types";

/* O SourceChip daqui lê a fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const DADOS: DiagnosticoPropostaData = {
  meta: { squad: "Diagnóstico & Ideação", question: "", orchestrator: "", date: "01/10/2026", members: [] },
  titulo: "Bônus e vigência certos na cotação",
  resumo: { lead: "O erro nasce na etapa 3.", pontos_de_erro: 2, oportunidades: 3, recomendadas: 1 },
  diagnostico: {
    numeros: [{ valor: "57%", rotulo: "das pendências são de bônus, vigência ou código" }],
    sintese: "A etapa 3 pede a classe a quem não conhece a regra [fonte: caso-auto-compara/jornada-do-simulador.md].",
    pontos: [
      {
        id: "Erro 1",
        passo: "Etapa 3 · Seguro atual",
        dado: "Classe de bônus de quem não sabe informar",
        o_que_acontece: "A tela usa os anos de seguro como classe [fonte: caso-auto-compara/jornada-do-simulador.md].",
        causa: "Anos de seguro não é classe.",
        consequencia: "A classe sai acima da devida.",
        peso: "1.750 pendências por mês",
        participacao: 33,
      },
      {
        id: "Erro 3",
        passo: "Etapa 3 · Seguro atual",
        dado: "Fim de vigência da apólice atual",
        o_que_acontece: "O campo vem preenchido.",
        causa: "A data oferecida não é a da apólice.",
        consequencia: "Pendência por vigência divergente.",
      },
    ],
    achados: [],
  },
  conceitos: [
    {
      nome: "Datas no lugar da classe",
      conceito: "A etapa 3 deixa de pedir a classe e calcula a partir das datas.",
      ataca: ["Erro 1"],
      score: 93,
      rank: 1,
      impacto: 88,
      esforco: 45,
    },
    {
      nome: "Vigência em branco com faixa de dias",
      conceito: "O campo passa a vir em branco.",
      ataca: ["Erro 3"],
      score: 80,
      rank: 2,
      impacto: 62,
      esforco: 15,
    },
  ],
  decisao: {
    criterios: [
      { nome: "Operacional", peso: 1 },
      { nome: "Comercial", peso: 1 },
      { nome: "Financeiro", peso: 1 },
    ],
    matriz: [
      { ideia: "Datas no lugar da classe", vencedora: true, celulas: [5, 4, 5], total: 93 },
      { ideia: "Vigência em branco com faixa de dias", vencedora: false, celulas: [4, 4, 4], total: 80 },
    ],
    ranking: [
      { ideia: "Datas no lugar da classe", score: 93, vencedora: true, impacto: 88, esforco: 45 },
      { ideia: "Vigência em branco com faixa de dias", score: 80, vencedora: false, impacto: 62, esforco: 15 },
    ],
    eliminados: [{ conceito: "Tolerância de uma classe", motivo: "Depende de mudar regra de seguradora." }],
  },
  riscos: { por_conceito: [], premissas_criticas: [] },
  recomendacao: {
    principal: "Começar pela etapa 3.",
    racional: "Ataca a maior fonte de pendência.",
    recomendados: [{ conceito: "Datas no lugar da classe" }],
  },
  estimativa: {
    horizonte: "12 meses depois da entrada em produção.",
    itens: [
      {
        ordem: 1,
        melhoria: "Datas no lugar da classe",
        beneficio: "R$ 4,6 mi",
        custo: "R$ 555 mil",
        prazo: "6 semanas",
        como_se_chega: "557 apólices por mês [premissa: redução a confirmar em teste].",
      },
    ],
    total: { beneficio: "R$ 4,6 mi em 12 meses.", efeito: "557 apólices a mais por mês. Faltam 4,2 p.p. para a meta." },
    kr: { indicador: "Taxa de emissão", de: "83,0%", para: "85,8%", meta: "90%" },
  },
  premissas: [
    { id: "P1", premissa: "Comissão média por apólice", valor: "R$ 600.", estado: "confirmada" },
    { id: "P3", premissa: "Pendências de código que não viram apólice", valor: "25%.", estado: "ajustada" },
  ],
  validacoes: [
    {
      fase: "Priorização por impacto",
      pergunta: "Quais três melhorias entram primeiro?",
      resposta: "Datas, vigência e código.",
      efeito: "A leitura da apólice saiu da primeira onda.",
    },
  ],
  lacunas: [],
  fontes_consultadas: [{ recorte: "caso-auto-compara/jornada-do-simulador.md", documento: "Especificação funcional" }],
  // As cinco seções de 13/10.
  mercado: {
    lacuna_de_oferta: "Ninguém mostra que o preço depende de confirmação.",
    referencias: [
      {
        id: "R1",
        referencia: "Comparador par, cotação com documento",
        o_que_faz: "Pede a apólice anterior antes do preço [fonte: bonus-e-vigencia-auto/pares-na-cotacao.md].",
        o_que_diz: "Contorna o Erro 1.",
      },
    ],
  },
  comite: {
    criterios: ["Regulatório", "Retorno", "Esforço", "Sinergia", "Experiência do cliente"],
    linhas: [{ ideia: "Datas no lugar da classe", valores: ["Sem dado novo", "Alto", "3 sprints", "Todas as seguradoras", "Duas perguntas fáceis"] }],
  },
  cenarios: {
    condicoes: { conservador: "Reduções pela metade.", otimista: "Sem efeito no abandono." },
    linhas: [{ ideia: "Datas no lugar da classe", conservador: "R$ 0,0 mi", base: "R$ 4,6 mi", otimista: "R$ 6,4 mi" }],
    total: { ideia: "Total", conservador: "R$ 1,7 mi", base: "R$ 8,0 mi", otimista: "R$ 10,6 mi" },
  },
  detalhamento: [
    {
      ideia: "Datas no lugar da classe",
      regras_de_negocio: ["Quando a pessoa tem seguro, o processo pergunta as datas."],
      escopo: "Etapa 3: sai a lista de classes.",
      requisitos_funcionais: ["Tabela de faixas por seguradora."],
      como_medir: "Pendência de classe por versão.",
    },
    {
      ideia: "Vigência em branco com faixa de dias",
      regras_de_negocio: ["Quando a pessoa tem seguro, o campo de vigência não traz valor."],
      escopo: "Etapa 3: sai o valor já preenchido.",
      requisitos_funcionais: ["Campo de data sem valor inicial."],
    },
  ],
  briefing: [
    { pergunta: "Origem da demanda", respondida: true, o_que_veio: "Dados e comportamento." },
    { pergunta: "Público afetado", respondida: false, o_que_veio: "Quem preenche em cada canal." },
  ],
};

const entrada = (data: DiagnosticoPropostaData): Entrada => ({ raw: data, limpo: deepCleanRefs(data) });

function desenhar(slug: string, data: DiagnosticoPropostaData) {
  const mod = MODULOS[slug];
  const props = mod.adapter(entrada(data));
  if (props === null) return null;
  render(createElement(mod.componente, props as object));
  return props;
}

describe("módulos do diagnóstico com proposta", () => {
  it("a forma é reconhecida antes da do comitê e tem layout", () => {
    expect(deliverableKind(DADOS)).toBe("diagnostico");
    expect(LAYOUTS.diagnostico.cabecalho).toBe("cabecalho-do-diagnostico");
    expect(LAYOUTS.diagnostico.abas.map((a) => a.label)).toEqual([
      "Diagnóstico",
      "Oportunidades",
      "Proposta",
      "Processo",
    ]);
    for (const slug of LAYOUTS.diagnostico.abas.flatMap((a) => a.modulos.flat())) {
      expect(MODULOS[slug], slug).toBeDefined();
    }
  });

  it("sem os pontos de erro e a estimativa, o comitê continua sendo o comitê", () => {
    const { diagnostico: _d, estimativa: _e, ...comite } = DADOS;
    expect(deliverableKind(comite as never)).toBe("opportunity");
  });

  it("o cabeçalho leva a conta do documento", () => {
    const props = MODULOS["cabecalho-do-diagnostico"].adapter(entrada(DADOS)) as { leadNote?: string };
    expect(props.leadNote).toBe("2 pontos de erro · 3 oportunidades avaliadas · 1 recomendada");
  });

  it("fechado, o ponto de erro mostra etapa, peso e o dado; aberto, a causa e a consequência", () => {
    desenhar("pontos-de-erro-da-jornada", DADOS);
    expect(screen.getByText("Classe de bônus de quem não sabe informar")).toBeInTheDocument();
    expect(screen.getByText("1.750 pendências por mês")).toBeInTheDocument();
    expect(screen.getByText("33%")).toBeInTheDocument();
    expect(screen.queryByText("Causa:")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Classe de bônus de quem não sabe informar"));
    expect(screen.getAllByText("Causa:")).toHaveLength(1);
    expect(screen.getAllByText("Consequência:")).toHaveLength(1);
    expect(screen.queryByText(/\[fonte:/)).not.toBeInTheDocument();
  });

  it("só a oportunidade recomendada ganha o crachá", () => {
    desenhar("oportunidades-de-melhoria", DADOS);
    expect(screen.getAllByText("Recomendada")).toHaveLength(1);
    expect(screen.getByText("Nota 93")).toBeInTheDocument();
    expect(screen.getByText("Ataca: Erro 3")).toBeInTheDocument();
  });

  it("a matriz traz as lentes que o squad declarou, na ordem em que vieram", () => {
    const props = MODULOS["matriz-de-impacto"].adapter(entrada(DADOS)) as { criterios: { nome: string }[] };
    expect(props.criterios.map((c) => c.nome)).toEqual(["Operacional", "Comercial", "Financeiro"]);
  });

  it("a estimativa deixa a conta sob a linha e a premissa sai do texto", () => {
    desenhar("estimativa-por-melhoria", DADOS);
    expect(screen.getByText("R$ 4,6 mi")).toBeInTheDocument();
    expect(screen.getByText("Como se chega:")).toBeInTheDocument();
    expect(screen.queryByText(/\[premissa:/)).not.toBeInTheDocument();
  });

  it("o KR sai em números, com o indicador, de onde sai e a meta, e a frase do efeito como leitura", () => {
    desenhar("estimativa-por-melhoria", DADOS);
    expect(screen.getByText("85,8%")).toBeInTheDocument();
    expect(screen.getByText("Taxa de emissão · de 83,0% · meta 90%")).toBeInTheDocument();
    expect(screen.getByText("557 apólices a mais por mês. Faltam 4,2 p.p. para a meta.")).toBeInTheDocument();
  });

  it("sem o KR em números, o efeito em prosa é o valor do bloco", () => {
    desenhar("estimativa-por-melhoria", { ...DADOS, estimativa: { ...DADOS.estimativa, kr: undefined } });
    expect(screen.queryByText("85,8%")).not.toBeInTheDocument();
    expect(screen.getByText("557 apólices a mais por mês. Faltam 4,2 p.p. para a meta.")).toBeInTheDocument();
  });

  it("a premissa diz o estado dela", () => {
    desenhar("premissas-da-estimativa", DADOS);
    expect(screen.getByText("Confirmada")).toBeInTheDocument();
    expect(screen.getByText("Ajustada na validação")).toBeInTheDocument();
  });

  it("a validação humana mostra a resposta e o que mudou", () => {
    desenhar("validacoes-humanas", DADOS);
    expect(screen.getByText("Quais três melhorias entram primeiro?")).toBeInTheDocument();
    expect(screen.getByText("Respondido:")).toBeInTheDocument();
    expect(screen.getByText("O que mudou:")).toBeInTheDocument();
  });

  it("bloco sem dado some", () => {
    expect(desenhar("lacunas-de-conhecimento", DADOS)).toBeNull();
    expect(desenhar("fora-do-escopo", { ...DADOS, decisao: { ...DADOS.decisao, eliminados: [] } })).toBeNull();
    expect(desenhar("validacoes-humanas", { ...DADOS, validacoes: [] })).toBeNull();
    expect(desenhar("referencias-de-mercado", { ...DADOS, mercado: undefined })).toBeNull();
    expect(desenhar("leitura-para-o-comite", { ...DADOS, comite: undefined })).toBeNull();
    expect(desenhar("cenarios-por-ideia", { ...DADOS, cenarios: undefined })).toBeNull();
    expect(desenhar("ficha-de-ideacao", { ...DADOS, detalhamento: [] })).toBeNull();
    expect(desenhar("briefing-da-sessao", { ...DADOS, briefing: [] })).toBeNull();
  });

  it("a referência de mercado diz o que faz, com a fonte em chip, e o que diz da hipótese", () => {
    desenhar("referencias-de-mercado", DADOS);
    expect(screen.getByText("Comparador par, cotação com documento")).toBeInTheDocument();
    expect(screen.getByText("O que diz da hipótese:")).toBeInTheDocument();
    expect(screen.getByText("Lacuna de oferta:")).toBeInTheDocument();
    expect(screen.queryByText(/\[fonte:/)).not.toBeInTheDocument();
  });

  it("a leitura para o comitê traz os cinco critérios do rito, na ordem", () => {
    const props = MODULOS["leitura-para-o-comite"].adapter(entrada(DADOS)) as { criterios: string[] };
    expect(props.criterios).toEqual(["Regulatório", "Retorno", "Esforço", "Sinergia", "Experiência do cliente"]);
    desenhar("leitura-para-o-comite", DADOS);
    expect(screen.getByText("Experiência do cliente")).toBeInTheDocument();
    expect(screen.getByText("Duas perguntas fáceis")).toBeInTheDocument();
  });

  it("os cenários fecham com o total e dizem a condição de cada um, sem repetir custo e prazo", () => {
    desenhar("cenarios-por-ideia", DADOS);
    expect(screen.getByText("R$ 10,6 mi")).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("Conservador:")).toBeInTheDocument();
    expect(screen.queryByText("Base:")).not.toBeInTheDocument();
    expect(screen.queryByText("Custo")).not.toBeInTheDocument();
    expect(screen.queryByText("Prazo")).not.toBeInTheDocument();
  });

  it("a sessão gravada antes de 14/10 ainda mostra custo e prazo nos cenários, se os trouxer", () => {
    const cenarios = {
      ...DADOS.cenarios!,
      linhas: [{ ...DADOS.cenarios!.linhas[0], custo: "R$ 555 mil", prazo: "6 semanas" }],
    };
    desenhar("cenarios-por-ideia", { ...DADOS, cenarios });
    expect(screen.getByText("Custo")).toBeInTheDocument();
    expect(screen.getByText("6 semanas")).toBeInTheDocument();
  });

  it("a primeira ficha de ideação entra aberta e as demais abrem no clique", () => {
    desenhar("ficha-de-ideacao", DADOS);
    expect(screen.getAllByText("Regras de negócio")).toHaveLength(1);
    expect(screen.getByText("Como medir:")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Vigência em branco com faixa de dias"));
    expect(screen.getAllByText("Regras de negócio")).toHaveLength(2);
    expect(screen.getAllByText("Requisitos funcionais")).toHaveLength(2);
  });

  it("o briefing conta as perguntas em branco e marca cada uma", () => {
    desenhar("briefing-da-sessao", DADOS);
    expect(screen.getByText("Briefing da área · 1 pergunta em branco")).toBeInTheDocument();
    expect(screen.getAllByText("Em branco")).toHaveLength(1);
  });
});
