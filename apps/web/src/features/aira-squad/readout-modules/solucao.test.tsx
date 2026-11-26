/**
 * Os módulos da ideação da solução (15/10): a forma é reconhecida antes das
 * do diagnóstico (ela carrega a solução do case e a decisão do comitê), o
 * cabeçalho leva a conta do documento, o checklist diz a resposta em crachá,
 * o bloco sem dado some, o .md segue a ordem do rito e o layout só aponta para
 * módulo que existe.
 */

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { IdeacaoDaSolucaoData } from "../lib/squad-engine";
import { deepCleanRefs, deliverableKind } from "../lib/readout";
import { solucaoToMarkdown } from "../lib/readout-markdown";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { Entrada } from "./types";

/* O SourceChip daqui lê a fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const DADOS: IdeacaoDaSolucaoData = {
  meta: { squad: "Ideação da solução", question: "", orchestrator: "", date: "15/10/2026", members: [] },
  titulo: "Vigência em branco com faixa de dias",
  resumo: {
    lead: "O campo de vigência passa a vir em branco, com uma faixa de dias aceita.",
    itens_funcionais: 25,
    requisitos: 12,
    componentes_tocados: 4,
  },
  objetivo: {
    frase: "Implementar a vigência em branco com faixa de dias na etapa 3 da cotação, aumentando a taxa de emissão.",
    motivador: "A vigência preenchida gera pendência por divergência [fonte: caso-auto-compara/jornada-do-simulador.md].",
    origem_da_ideia: "A sessão de diagnóstico de 13/10, segunda ideia priorizada.",
  },
  krs: {
    itens: [
      {
        kr: "KR2 · Taxa de emissão",
        hoje: "83,0%",
        efeito: "+1,0 p.p. (84,0%, meta 90%)",
        como_se_chega: "953 pendências de vigência por mês [fonte: caso-auto-compara/pendencias.md], 60% viram apólice [premissa: redução a confirmar em teste].",
      },
    ],
    bp: {
      volume: "6.700 apólices a mais",
      horizonte: "12 meses depois da entrada em produção",
      como_se_chega: "557 apólices por mês vezes 12 meses.",
    },
  },
  cenario: {
    atual: {
      caracteristicas: ["O campo de vigência vem preenchido com a data de hoje [fonte: caso-auto-compara/jornada-do-simulador.md]."],
      impacto: ["953 pendências por mês por vigência divergente."],
      oportunidades: ["Deixar a pessoa informar a data que está na apólice."],
    },
    proposto: {
      caracteristicas: ["O campo vem em branco e aceita uma faixa de 30 dias."],
      impacto: ["Menos 60% das pendências de vigência [premissa: a confirmar em teste]."],
      oportunidades: ["Ler a apólice anterior para preencher a data."],
    },
  },
  premissas_do_projeto: [
    { id: "PP1", premissa: "Aprovação do comitê de mudanças", quem_aprova: "Comitê de mudanças", estado: "a_abrir", prazo: "2 semanas [premissa: ciclo do comitê].", se_falhar: "O projeto não entra na fila de desenvolvimento." },
    { id: "PP2", premissa: "Teste de segurança da cotação", quem_aprova: "Segurança da informação do banco", estado: "em_andamento" },
    { id: "PP3", premissa: "Equipe de desenvolvimento alocada", quem_aprova: "Desenvolvimento (MJV)", estado: "cumprida" },
  ],
  checklist: {
    grupos: [
      {
        grupo: "Produto",
        itens: [
          { item: "Emissão", resposta: "muda", o_que_muda: "A data de vigência passa a ser a informada [fonte: caso-auto-compara/jornada-do-simulador.md].", dono: "Produto auto" },
          { item: "Formas de pagamento", resposta: "sem_alteracao", o_que_muda: "O pagamento não depende da vigência.", dono: "Produto auto" },
        ],
      },
      {
        grupo: "Comissões e finanças",
        itens: [
          { item: "Comissão", resposta: "nao_se_aplica", o_que_muda: "Não há regra de comissão por vigência.", dono: "Finanças" },
          { item: "Repasse", resposta: "sem_alteracao", o_que_muda: "Segue o fluxo atual.", dono: "Finanças" },
        ],
      },
    ],
  },
  requisitos: {
    grupos: [
      {
        grupo: "Campo e texto da cotação",
        itens: [
          { id: "RF1", requisito: "O campo de vigência abre sem valor inicial.", verificacao: "Abrir a etapa 3 e conferir o campo vazio." },
          { id: "RF2", requisito: "O campo aceita datas de até 30 dias à frente.", verificacao: "Informar 31 dias e receber a recusa." },
        ],
      },
    ],
  },
  solucao: {
    sintese: "A pessoa informa a data da apólice e a cotação segue com ela [fonte: caso-auto-compara/jornada-do-simulador.md].",
    etapas: [
      { id: "Etapa 1", quem: "Pessoa", etapa: "Informa a vigência", o_que_acontece: "O campo vazio recebe a data da apólice.", quem_decide: "Ninguém, é automático", o_que_pode_falhar: "Data fora da faixa." },
      { id: "Etapa 2", quem: "Cotação", etapa: "Valida a faixa", o_que_acontece: "A regra confere os 30 dias." },
    ],
    produto_minimo: "Só a etapa 3 do simulador, com a faixa de 30 dias, no canal web.",
    dependencias: ["Tabela de faixas por seguradora."],
  },
  decisao: { eliminados: [{ conceito: "Leitura da apólice anterior", motivo: "Depende de OCR que o banco não tem." }] },
  componentes: [
    { componente: "Cotação", o_que_faz: "Monta o pedido de cotação com os dados da etapa 3.", muda: true, o_que_muda: "O campo de vigência passa a aceitar vazio [fonte: caso-auto-compara/jornada-do-simulador.md].", dono: "Produto auto" },
    { componente: "Partner API Gateway", o_que_faz: "Leva o pedido às seguradoras.", muda: false, o_que_muda: "N/A: o contrato da API não muda.", dono: "Integração" },
  ],
  custos: {
    capex: [
      { area: "Desenvolvimento (MJV)", custo: "R$ 185 mil", como_se_chega: "3 sprints de uma célula [premissa: célula de 4 pessoas]." },
      { area: "Cyber do banco", custo: "R$ 9 mil", como_se_chega: "Um teste de segurança." },
    ],
    total_capex: "R$ 194 mil",
    prazo: "1 mês",
    prazo_por_frente: [{ frente: "Desenvolvimento", prazo: "3 semanas", o_que_atrasa: "A fila do comitê de mudanças." }],
    opex: [{ item: "Nuvem", custo_mensal: "R$ 500" }],
    total_opex_mensal: "R$ 500",
    contra_o_bp: "Retorno em 2 meses de comissão [fonte: caso-auto-compara/pendencias.md].",
  },
  briefing: [{ pergunta: "Origem da demanda", respondida: true, o_que_veio: "A sessão de diagnóstico." }],
  premissas: [{ id: "P1", premissa: "Pendências que viram apólice", valor: "60%.", estado: "a_confirmar" }],
  validacoes: [{ fase: "Escopo", pergunta: "A faixa é de 30 dias?", resposta: "Sim.", efeito: "" }],
  lacunas: [],
  fontes_consultadas: [{ recorte: "caso-auto-compara/jornada-do-simulador.md", documento: "Especificação funcional" }],
};

const VAZIO: IdeacaoDaSolucaoData = {
  meta: DADOS.meta,
  titulo: "",
  resumo: {},
  objetivo: { frase: "" },
  krs: { itens: [] },
  cenario: {},
  premissas_do_projeto: [],
  checklist: { grupos: [] },
  requisitos: { grupos: [] },
  solucao: { etapas: [] },
  componentes: [],
  custos: { capex: [] },
};

const NOVOS = [
  "cabecalho-da-solucao",
  "objetivo-e-motivador",
  "krs-e-bc",
  "cenario-e-escopo",
  "premissas-do-projeto",
  "checklist-funcional",
  "requisitos-funcionais",
  "componentes-impactados",
  "custos-e-prazos-por-area",
];

const entrada = (data: IdeacaoDaSolucaoData): Entrada => ({ raw: data, limpo: deepCleanRefs(data) });

function desenhar(slug: string, data: IdeacaoDaSolucaoData) {
  const mod = MODULOS[slug];
  const props = mod.adapter(entrada(data));
  if (props === null) return null;
  render(createElement(mod.componente, props as object));
  return props;
}

describe("módulos da ideação da solução", () => {
  it("a forma é reconhecida antes das do diagnóstico", () => {
    expect(deliverableKind(DADOS)).toBe("solucao");
    // Sem o trio do rito a forma não cai em nenhuma das vizinhas: a solução
    // sem indicadores não é o case, o cenário sem a matriz não é a crise e a
    // decisão sem riscos não é o comitê.
    const { checklist: _c, componentes: _p, custos: _k, ...resto } = DADOS;
    const semOTrio = deliverableKind(resto as never);
    expect(semOTrio).not.toBe("diagnostico");
    expect(semOTrio).not.toBe("case");
    expect(semOTrio).not.toBe("canal");
    expect(semOTrio).toBe("unknown");
  });

  it("cada módulo novo tem o que mostrar com os dados e some sem eles", () => {
    for (const slug of NOVOS) {
      expect(MODULOS[slug].adapter(entrada(DADOS)), slug).not.toBeNull();
    }
    for (const slug of NOVOS.filter((s) => s !== "cabecalho-da-solucao")) {
      expect(MODULOS[slug].adapter(entrada(VAZIO)), slug).toBeNull();
    }
  });

  it("o cabeçalho leva a conta do documento", () => {
    const props = MODULOS["cabecalho-da-solucao"].adapter(entrada(DADOS)) as { leadNote?: string; title: string };
    expect(props.title).toBe("Vigência em branco com faixa de dias");
    expect(props.leadNote).toBe("25 itens funcionais · 12 requisitos · 4 componentes tocados");
  });

  it("o objetivo abre em destaque e o motivador leva a fonte em chip", () => {
    desenhar("objetivo-e-motivador", DADOS);
    expect(screen.getByText("Objetivo")).toBeInTheDocument();
    expect(screen.getByText(/Implementar a vigência em branco/)).toBeInTheDocument();
    expect(screen.getByText("Motivador:")).toBeInTheDocument();
    expect(screen.getByText("Origem da ideia:")).toBeInTheDocument();
    expect(screen.queryByText(/\[fonte:/)).not.toBeInTheDocument();
  });

  it("os KRs saem em tabela com a conta sob a linha, e o BP em destaque", () => {
    desenhar("krs-e-bc", DADOS);
    expect(screen.getByText("KR2 · Taxa de emissão")).toBeInTheDocument();
    expect(screen.getByText("83,0%")).toBeInTheDocument();
    expect(screen.getAllByText("Como se chega:")).toHaveLength(2);
    expect(screen.getByText("6.700 apólices a mais")).toBeInTheDocument();
    expect(screen.queryByText(/\[premissa:/)).not.toBeInTheDocument();
  });

  it("o cenário atual e o escopo proposto saem na mesma tríade", () => {
    desenhar("cenario-e-escopo", DADOS);
    expect(screen.getByText("Cenário atual")).toBeInTheDocument();
    expect(screen.getByText("Escopo proposto")).toBeInTheDocument();
    expect(screen.getAllByText("Características do produto")).toHaveLength(2);
    expect(screen.getAllByText("Impacto pro negócio")).toHaveLength(2);
    expect(screen.getAllByText("Oportunidades e necessidade de evoluções")).toHaveLength(2);
  });

  it("a premissa do projeto diz o estado e quem aprova", () => {
    desenhar("premissas-do-projeto", DADOS);
    expect(screen.getByText("A abrir")).toBeInTheDocument();
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
    expect(screen.getByText("Cumprida")).toBeInTheDocument();
    expect(screen.getByText("Quem aprova: Comitê de mudanças")).toBeInTheDocument();
    expect(screen.getByText("Se falhar:")).toBeInTheDocument();
  });

  it("o checklist mostra a resposta em crachá, grupo a grupo", () => {
    desenhar("checklist-funcional", DADOS);
    expect(screen.getByText("Itens funcionais")).toBeInTheDocument();
    expect(screen.getByText("Produto")).toBeInTheDocument();
    expect(screen.getByText("Comissões e finanças")).toBeInTheDocument();
    expect(screen.getAllByText("Muda")).toHaveLength(1);
    expect(screen.getAllByText("Sem alteração")).toHaveLength(2);
    expect(screen.getAllByText("N/A")).toHaveLength(1);
  });

  it("o requisito leva o id e a forma de conferir", () => {
    desenhar("requisitos-funcionais", DADOS);
    expect(screen.getByText("RF1")).toBeInTheDocument();
    expect(screen.getAllByText("Como conferir:")).toHaveLength(2);
  });

  it("o componente que muda ganha o crachá e o que não muda diz N/A", () => {
    desenhar("componentes-impactados", DADOS);
    expect(screen.getByText("Componentização")).toBeInTheDocument();
    expect(screen.getByText("Muda")).toBeInTheDocument();
    expect(screen.getByText("N/A")).toBeInTheDocument();
    expect(screen.getByText("Quem assina: Integração")).toBeInTheDocument();
  });

  it("os custos fecham com o total, os quatro totais e as tabelas de prazo e Opex", () => {
    desenhar("custos-e-prazos-por-area", DADOS);
    expect(screen.getByText("Desenvolvimento (MJV)")).toBeInTheDocument();
    expect(screen.getByText("R$ 185 mil")).toBeInTheDocument();
    expect(screen.getAllByText("R$ 194 mil")).toHaveLength(2);
    expect(screen.getByText("Capex total")).toBeInTheDocument();
    expect(screen.getByText("Contra o BP")).toBeInTheDocument();
    expect(screen.getByText("Prazo por frente")).toBeInTheDocument();
    expect(screen.getByText("Nuvem")).toBeInTheDocument();
  });

  it("o fluxo funcional é a jornada da solução com os rótulos do layout", () => {
    const rotulos = LAYOUTS.solucao.rotulos?.["jornada-da-solucao"];
    const props = MODULOS["jornada-da-solucao"].adapter(entrada(DADOS), { rotulos }) as { titulo: string; rotuloAchados: string };
    expect(props.titulo).toBe("Fluxo funcional");
    expect(props.rotuloAchados).toBe("Do que o fluxo depende");
  });

  it("o .md segue a ordem do rito", () => {
    const md = solucaoToMarkdown(DADOS);
    expect(md).toContain("## Objetivo");
    expect(md).toContain("Implementar a vigência em branco com faixa de dias");
    expect(md).toContain("## OKRs e BC");
    expect(md).toContain("## Cenário atual");
    expect(md).toContain("## Escopo proposto");
    expect(md).toContain("## Premissas do projeto");
    expect(md).toContain("## Itens funcionais");
    expect(md).toContain("## Requisitos funcionais");
    expect(md).toContain("## Fluxo funcional");
    expect(md).toContain("## Fora do escopo");
    expect(md).toContain("## Componentização");
    expect(md).toContain("## Custos e prazos");
    expect(md).toContain("## Processo");
    expect(md.indexOf("## Objetivo")).toBeLessThan(md.indexOf("## Custos e prazos"));
    expect(md.indexOf("## Custos e prazos")).toBeLessThan(md.indexOf("## Processo"));
    expect(md).not.toContain("[fonte:");
  });

  it("o layout lista os nove módulos novos, e todos existem no registro", () => {
    expect(LAYOUTS.solucao.cabecalho).toBe("cabecalho-da-solucao");
    expect(LAYOUTS.solucao.abas.map((a) => a.label)).toEqual([
      "Objetivo",
      "Cenário e escopo",
      "Requisitos",
      "Componentização",
      "Custos e prazos",
      "Processo",
    ]);
    const doLayout = [LAYOUTS.solucao.cabecalho, ...LAYOUTS.solucao.abas.flatMap((a) => a.modulos.flat())];
    for (const slug of NOVOS) expect(doLayout, slug).toContain(slug);
    for (const slug of doLayout) expect(MODULOS[slug], slug).toBeDefined();
  });
});
