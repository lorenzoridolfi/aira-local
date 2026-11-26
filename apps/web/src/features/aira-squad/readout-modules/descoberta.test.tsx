/**
 * Os módulos da descoberta de iniciativa e do business case do experimento: as
 * duas formas são reconhecidas antes da voz e do diagnóstico, o cabeçalho leva
 * a conta do que ainda é premissa, os perfis e a jornada reaproveitam os
 * desenhos da voz e do ponto de erro com os rótulos próprios, e o indicador
 * sem meta nem linha de base some.
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { deepCleanRefs, deliverableKind } from "../lib/readout";
import type { CaseData, DescobertaData } from "./descoberta";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { Entrada } from "./types";

/* O SourceChip daqui lê a fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const META = { squad: "Descoberta da voz na cobrança", question: "", orchestrator: "", date: "06/10/2026", members: [] };

const DESCOBERTA = {
  meta: META,
  titulo: "Falta ler o lado de quem deve na renegociação?",
  resumo: { lead: "A renegociação quebra depois do sim.", hipoteses: 5, alternativas: 6, a_confirmar: 7 },
  diagnostico: {
    numeros: [{ valor: "4,3%", rotulo: "de inadimplência acima de 90 dias" }],
    pontos: [
      {
        id: "Hipótese 2",
        passo: "No acordo",
        dado: "Contraproposta que ninguém devolve",
        o_que_acontece: "A conversa termina sem oferta [fonte: voz-cobranca-bradesco/speech-analytics-e-ia.md].",
        causa: "O valor proposto não fica registrado.",
        consequencia: "O acordo não acontece.",
      },
    ],
    achados: [],
  },
  cliente: {
    sintese: "Três públicos: quem deve, quem cobra e quem decide.",
    base: "Fonte pública de 2025 e 2026.",
    publicos: [
      {
        id: "P1",
        nome: "Quem deve",
        pergunta: "Como fala e o que tenta fazer quem está em atraso.",
        perfis: [
          {
            nome: "Propõe um valor e ninguém devolve",
            como_fala: "não posso pagar quinhentos, mas tenho trezentos e cinquenta",
            onde_aparece: "na ligação com a assessoria",
            confianca: "media",
          },
        ],
        nota: "O peso de cada perfil só a amostra dá [fonte: voz-cobranca-bradesco/vocabulario-do-devedor.md].",
      },
      { id: "P9", nome: "Público sem perfil", perfis: [] },
    ],
    lacuna: "Falta ouvir a área e as assessorias.",
  },
  conceitos: [],
  decisao: { criterios: [], matriz: [] },
  recomendacao: { principal: "", racional: "" },
  estimativa: { itens: [] },
} as unknown as DescobertaData;

const CASE = {
  meta: { ...META, squad: "Case da voz na cobrança" },
  titulo: "O alerta só vale se a leitura acertar",
  resumo: { lead: "O experimento testa três hipóteses.", hipoteses: 3, indicadores: 7, a_confirmar: 6 },
  solucao: {
    sintese: "A solução devolve variáveis por ligação.",
    etapas: [
      {
        id: "Etapa 2",
        quem: "Solução",
        etapa: "Transcrição e anonimização",
        o_que_acontece: "O áudio vira texto [fonte: caso-inovabra-bradesco/proposta-do-parceiro.md].",
        quem_decide: "Ninguém, é automático.",
        o_que_pode_falhar: "Erro de palavra alto em fala espontânea.",
      },
    ],
    dependencias: ["Aprovação da segurança do banco."],
  },
  indicadores: [
    {
      nome: "Reclamação de cobrança",
      tipo: "guarda",
      linha_de_base: "A levantar: a área.",
      meta: "Não pode subir no piloto.",
      como_medir: "Manifestações por mil contatos.",
    },
    { nome: "Indicador sem medida", tipo: "resultado" },
  ],
  conceitos: [],
  decisao: { criterios: [], matriz: [] },
  recomendacao: { principal: "", racional: "" },
  estimativa: { itens: [] },
} as unknown as CaseData;

const entrada = (data: unknown): Entrada => ({ raw: data, limpo: deepCleanRefs(data) }) as Entrada;

function desenhar(slug: string, data: unknown) {
  const mod = MODULOS[slug];
  const props = mod.adapter(entrada(data));
  if (props === null) return null;
  render(createElement(mod.componente, props as object));
  return props;
}

describe("módulos da descoberta e do case", () => {
  it("as duas formas são reconhecidas e têm layout com módulos registrados", () => {
    expect(deliverableKind(DESCOBERTA)).toBe("descoberta");
    expect(deliverableKind(CASE)).toBe("case");
    expect(LAYOUTS.descoberta.abas.map((a) => a.label)).toEqual([
      "Mapeamento da oportunidade",
      "Quem é o cliente",
      "Solução e parceiro",
      "Mercado e modelo de negócio",
      "Processo",
    ]);
    expect(LAYOUTS.case.abas.map((a) => a.label)).toEqual([
      "Solução detalhada",
      "Hipóteses e benefícios",
      "Indicadores de sucesso",
      "Viabilidade financeira",
      "Processo",
    ]);
    for (const slug of [...LAYOUTS.descoberta.abas, ...LAYOUTS.case.abas].flatMap((a) => a.modulos.flat())) {
      expect(MODULOS[slug], slug).toBeDefined();
    }
  });

  it("sem o cliente, a descoberta volta a ser o diagnóstico", () => {
    const { cliente: _c, ...diagnostico } = DESCOBERTA;
    expect(deliverableKind(diagnostico as never)).toBe("diagnostico");
  });

  it("os cabeçalhos levam a conta do que ainda é premissa", () => {
    const d = MODULOS["cabecalho-da-descoberta"].adapter(entrada(DESCOBERTA)) as { leadNote?: string };
    expect(d.leadNote).toBe("5 hipóteses de quebra · 6 alternativas avaliadas · 7 premissas a confirmar");
    const c = MODULOS["cabecalho-do-case"].adapter(entrada(CASE)) as { leadNote?: string };
    expect(c.leadNote).toBe("3 hipóteses escolhidas · 7 indicadores · 6 premissas a confirmar");
  });

  it("os perfis usam o desenho da voz com os rótulos do cliente e somem sem perfil", () => {
    desenhar("perfis-do-cliente", DESCOBERTA);
    expect(screen.getByText("Quem é o cliente, comportamento e preferências")).toBeInTheDocument();
    expect(screen.queryByText("Público sem perfil")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Quem deve/ }));
    expect(screen.getByText(/trezentos e cinquenta/)).toBeInTheDocument();
    expect(screen.getByText(/Onde aparece/)).toBeInTheDocument();
    const vazio = { ...DESCOBERTA, cliente: { publicos: [] } } as unknown as DescobertaData;
    expect(MODULOS["perfis-do-cliente"].adapter(entrada(vazio))).toBeNull();
  });

  it("a jornada usa o card do ponto de erro com quem decide e o que pode falhar", () => {
    desenhar("jornada-da-solucao", CASE);
    expect(screen.getByText("Jornada da solução")).toBeInTheDocument();
    expect(screen.queryByText("Onde o dado entra errado")).not.toBeInTheDocument();
    expect(screen.getByText("Transcrição e anonimização")).toBeInTheDocument();
    expect(screen.getByText("Do que a solução depende")).toBeInTheDocument();
  });

  it("o protótipo desenha cada tela com os blocos e some sem tela", () => {
    const comPrototipo = {
      ...DESCOBERTA,
      prototipo: {
        sintese: "Três telas em wireframe.",
        telas: [
          {
            id: "Tela 1",
            nome: "Painel do analista",
            para_quem: "Analista da área",
            blocos: [
              { tipo: "numeros", largura: "inteira", rotulo: "A semana em números", itens: ["Ligações lidas"] },
              { tipo: "botoes", largura: "metade", rotulo: "A leitura está certa?", conteudo: "Vira a concordância.", itens: ["Confirmar"] },
            ],
          },
          { nome: "Tela sem bloco", blocos: [] },
        ],
        o_que_testar: ["O analista decide sem abrir a ligação?"],
      },
    } as unknown as DescobertaData;
    desenhar("prototipo-de-baixa-resolucao", comPrototipo);
    expect(screen.getByText("Protótipo de baixa resolução")).toBeInTheDocument();
    expect(screen.getByText("Painel do analista")).toBeInTheDocument();
    expect(screen.queryByText("Tela sem bloco")).not.toBeInTheDocument();
    expect(screen.getByText("Ligações lidas")).toBeInTheDocument();
    expect(screen.getByText("Confirmar")).toBeInTheDocument();
    expect(screen.getByText("O analista decide sem abrir a ligação?")).toBeInTheDocument();
    expect(MODULOS["prototipo-de-baixa-resolucao"].adapter(entrada(DESCOBERTA))).toBeNull();
  });

  it("o indicador mostra o tipo, a linha de base antes da meta, e some sem nenhuma das duas", () => {
    desenhar("indicadores-de-sucesso", CASE);
    expect(screen.getByText("Definição dos indicadores de sucesso (KPIs)")).toBeInTheDocument();
    expect(screen.getByText("Reclamação de cobrança")).toBeInTheDocument();
    expect(screen.getByText("Guarda")).toBeInTheDocument();
    expect(screen.queryByText("Indicador sem medida")).not.toBeInTheDocument();
  });
});
