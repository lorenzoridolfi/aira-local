/**
 * Os módulos da leitura de voz com proposta: a forma é reconhecida antes da do
 * diagnóstico (ela carrega tudo o que ele carrega), o cabeçalho leva a conta
 * dos registros lidos, a dimensão mostra a distribuição fechada e a fala
 * aberta, os pontos de quebra reaproveitam o card do diagnóstico com outro
 * título e o bloco sem dado some.
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { deepCleanRefs, deliverableKind } from "../lib/readout";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { Entrada } from "./types";
import type { VozDaCobrancaData } from "./voz";

/* O SourceChip daqui lê a fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const DADOS: VozDaCobrancaData = {
  meta: { squad: "Voz na cobrança", question: "", orchestrator: "", date: "06/10/2026", members: [] },
  titulo: "Quem paga e continua cobrado",
  resumo: { lead: "A quebra nasce depois do pagamento.", registros_lidos: 9000, pontos_de_quebra: 2, acoes: 3, recomendadas: 1 },
  leitura: {
    sintese: "A maioria quer acordo [fonte: caso-voz-bradesco/classificacao-por-dimensao.md].",
    base: "9.000 registros, 7.920 classificados [fonte: caso-voz-bradesco/amostra-e-recorte.md].",
    dimensoes: [
      {
        id: "D1",
        nome: "Motivo do atraso",
        pergunta: "Por que o devedor deixou de pagar.",
        categorias: [
          { nome: "Imprevisto", registros: "900", participacao: 18, confianca: "media" },
          {
            nome: "Perda de emprego ou de renda",
            registros: "1.840",
            participacao: 37,
            verbatim: "Fiquei sem serviço e o cartão foi ficando para trás.",
            concentra: "cartão, de 91 a 180 dias",
            confianca: "media",
          },
        ],
        nota: "Nome cedido a outra pessoa tem poucos registros [fonte: voz-cobranca-bradesco/motivos-e-objecoes.md].",
      },
      { id: "D9", nome: "Dimensão sem categoria", categorias: [] },
    ],
    sem_classificacao: "1.080 registros sem fala do devedor.",
  },
  diagnostico: {
    numeros: [{ valor: "9.000", rotulo: "registros lidos" }],
    sintese: "A recuperação quebra depois do acordo.",
    pontos: [
      {
        id: "Quebra 1",
        passo: "Depois do pagamento",
        dado: "Pagou e a cobrança continua",
        o_que_acontece: "O pagamento não dá baixa [fonte: caso-voz-bradesco/desfecho-das-ligacoes.md].",
        causa: "A baixa depende de conciliação manual.",
        consequencia: "Reclamação e contato repetido.",
        peso: "1.130 registros",
        participacao: 31,
      },
    ],
    achados: [],
  },
  conceitos: [],
  decisao: { criterios: [], matriz: [] },
  recomendacao: { principal: "", racional: "" },
  estimativa: { itens: [] },
} as unknown as VozDaCobrancaData;

const entrada = (data: VozDaCobrancaData): Entrada => ({ raw: data, limpo: deepCleanRefs(data) });

function desenhar(slug: string, data: VozDaCobrancaData) {
  const mod = MODULOS[slug];
  const props = mod.adapter(entrada(data));
  if (props === null) return null;
  render(createElement(mod.componente, props as object));
  return props;
}

describe("módulos da leitura de voz com proposta", () => {
  it("a forma é reconhecida antes da do diagnóstico e tem layout", () => {
    expect(deliverableKind(DADOS)).toBe("voz");
    expect(LAYOUTS.voz.cabecalho).toBe("cabecalho-da-voz");
    expect(LAYOUTS.voz.abas.map((a) => a.label)).toEqual([
      "Voz do devedor",
      "Causa-raiz",
      "Ações",
      "Proposta",
      "Processo",
    ]);
    for (const slug of LAYOUTS.voz.abas.flatMap((a) => a.modulos.flat())) {
      expect(MODULOS[slug], slug).toBeDefined();
    }
  });

  it("sem a leitura, o diagnóstico continua sendo o diagnóstico", () => {
    const { leitura: _l, ...diagnostico } = DADOS;
    expect(deliverableKind(diagnostico as never)).toBe("diagnostico");
  });

  it("o cabeçalho leva a conta do documento", () => {
    const props = MODULOS["cabecalho-da-voz"].adapter(entrada(DADOS)) as { leadNote?: string };
    expect(props.leadNote).toBe("9.000 registros lidos · 2 pontos de quebra · 3 ações avaliadas · 1 recomendada");
  });

  it("a dimensão ordena as categorias pela parcela e some quando não tem nenhuma", () => {
    const props = MODULOS["leitura-da-voz"].adapter(entrada(DADOS)) as {
      dimensoes: { nome: string; categorias: { nome: string }[] }[];
    };
    expect(props.dimensoes.map((d) => d.nome)).toEqual(["Motivo do atraso"]);
    expect(props.dimensoes[0].categorias.map((c) => c.nome)).toEqual(["Perda de emprego ou de renda", "Imprevisto"]);
  });

  it("fechada mostra a distribuição; aberta traz a fala, onde pesa e a confiança", () => {
    desenhar("leitura-da-voz", DADOS);
    expect(screen.getByText("O que o devedor diz")).toBeInTheDocument();
    expect(screen.getByText("Perda de emprego ou de renda")).toBeInTheDocument();
    expect(screen.getByText("37%")).toBeInTheDocument();
    expect(screen.queryByText(/Fiquei sem serviço/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Motivo do atraso/ }));
    expect(screen.getByText(/Fiquei sem serviço/)).toBeInTheDocument();
    expect(screen.getByText("Pesa mais em: cartão, de 91 a 180 dias")).toBeInTheDocument();
    expect(screen.getAllByText("Confiança média")).toHaveLength(2);
    expect(screen.getByText("Por que o devedor deixou de pagar.")).toBeInTheDocument();
  });

  it("os pontos de quebra usam o card do diagnóstico com o título da forma", () => {
    desenhar("pontos-de-quebra-da-jornada", DADOS);
    expect(screen.getByText("Onde a recuperação quebra")).toBeInTheDocument();
    expect(screen.queryByText("Onde o dado entra errado")).not.toBeInTheDocument();
    expect(screen.getByText("Pagou e a cobrança continua")).toBeInTheDocument();
  });

  it("o ponto de erro do diagnóstico mantém o título dele", () => {
    desenhar("pontos-de-erro-da-jornada", DADOS);
    expect(screen.getByText("Onde o dado entra errado")).toBeInTheDocument();
  });

  it("sem dado, a leitura e os pontos de quebra somem", () => {
    const vazio = { ...DADOS, leitura: { dimensoes: [] }, diagnostico: { pontos: [] } } as VozDaCobrancaData;
    expect(MODULOS["leitura-da-voz"].adapter(entrada(vazio))).toBeNull();
    expect(MODULOS["pontos-de-quebra-da-jornada"].adapter(entrada(vazio))).toBeNull();
  });

  it("o layout dá os rótulos de ação aos módulos que reaproveita; sem ele valem os do diagnóstico", () => {
    const comAcoes = {
      ...DADOS,
      conceitos: [{ nome: "Pausa da régua", conceito: "Parar o contato por cinco dias úteis.", score: 87, rank: 1 }],
      estimativa: { itens: [{ ordem: 1, melhoria: "Pausa da régua", beneficio: "R$ 2,5 mi", custo: "R$ 108 mil", prazo: "4 semanas" }] },
    } as unknown as VozDaCobrancaData;
    const rotulos = LAYOUTS.voz.rotulos ?? {};
    const comRotulos = (slug: string) => {
      const mod = MODULOS[slug];
      const props = mod.adapter(entrada(comAcoes), { rotulos: rotulos[slug] });
      return render(createElement(mod.componente, props as object));
    };

    const acoes = comRotulos("oportunidades-de-melhoria");
    expect(screen.getByText("Ações propostas")).toBeInTheDocument();
    expect(screen.queryByText("Oportunidades de melhoria")).not.toBeInTheDocument();
    acoes.unmount();

    const estimativa = comRotulos("estimativa-por-melhoria");
    expect(screen.getByText("Efeito, custo e prazo")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Ação" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Efeito" })).toBeInTheDocument();
    expect(rotulos["estimativa-por-melhoria"].ganhoTotal).toBe("Efeito em valor");
    expect(screen.queryByText("Benefício, custo e prazo")).not.toBeInTheDocument();
    estimativa.unmount();

    desenhar("oportunidades-de-melhoria", comAcoes);
    expect(screen.getByText("Oportunidades de melhoria")).toBeInTheDocument();
  });
});
