/**
 * Os módulos da consulta com fonte (28/09): a forma é reconhecida pelo JSON, a
 * resposta escalada nunca aparece com confiança (aparece como escalada), a
 * fonte vira chip ao lado da frase e o bloco sem dado some.
 */

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { ConsultaData } from "../lib/squad-engine";
import { deepCleanRefs, deliverableKind } from "../lib/readout";
import { LAYOUTS } from "./layouts";
import { MODULOS } from "./registro";
import type { Entrada } from "./types";

/* O SourceChip daqui lê a fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const DADOS: ConsultaData = {
  meta: { squad: "Consulta de cobrança", question: "", orchestrator: "", date: "28/09/2026", members: [] },
  titulo: "Dúvidas de cobrança com Pix",
  consulta: { lead: "Duas respondidas, uma escalada.", perguntas: 3, respondidas_com_fonte: 2, escaladas: 1 },
  respostas: [
    {
      id: "P1",
      pergunta: "Onde fica o motivo da rejeição no retorno?",
      natureza: "tecnica",
      resposta_curta: "Nas posições 319 a 328 [fonte: cobranca-bradesco/ocorrencias-e-motivos.md].",
      passos: ["Ler a ocorrência 03.", "Ler o motivo."],
      fontes: ["cobranca-bradesco/ocorrencias-e-motivos.md"],
      confianca: "alta",
      escalar: false,
    },
    {
      id: "P2",
      pergunta: "Quanto custa o boleto com Pix?",
      natureza: "negocio",
      resposta_curta: "Não está nos documentos.",
      confianca: "baixa",
      lacuna: "o valor da tarifa",
      escalar: true,
    },
  ],
  lacunas: [{ pergunta_id: "P2", o_que_falta: "O valor da tarifa.", onde_deveria_estar: "Tabela de tarifas vigente" }],
  escalonamento: [{ pergunta_id: "P2", para_quem: "Produto", motivo: "Não há valor público de tarifa." }],
  divergencias_documentais: [],
  fontes_consultadas: [{ recorte: "cobranca-bradesco/ocorrencias-e-motivos.md", documento: "Manual CNAB 400", versao: "mar/2023" }],
};

const entrada = (data: ConsultaData): Entrada => ({ raw: data, limpo: deepCleanRefs(data) });

function desenhar(slug: string, data: ConsultaData) {
  const mod = MODULOS[slug];
  const props = mod.adapter(entrada(data));
  if (props === null) return null;
  render(createElement(mod.componente, props as object));
  return props;
}

describe("módulos da consulta com fonte", () => {
  it("a forma é reconhecida pelo JSON e tem layout", () => {
    expect(deliverableKind(DADOS)).toBe("consulta");
    expect(LAYOUTS.consulta.cabecalho).toBe("cabecalho-da-consulta");
    for (const slug of LAYOUTS.consulta.abas.flatMap((a) => a.modulos.flat())) {
      expect(MODULOS[slug], slug).toBeDefined();
    }
  });

  it("a resposta escalada aparece como escalada, sem crachá de confiança", () => {
    desenhar("respostas-com-fonte", DADOS);
    expect(screen.getByText("Confiança alta")).toBeInTheDocument();
    expect(screen.queryByText("Confiança baixa")).not.toBeInTheDocument();
    expect(screen.getByText("Escalada")).toBeInTheDocument();
    expect(screen.getByText("Não está nos documentos: o valor da tarifa")).toBeInTheDocument();
  });

  it("a tag de fonte sai do texto da resposta", () => {
    desenhar("respostas-com-fonte", DADOS);
    expect(screen.getByText(/Nas posições 319 a 328/)).toBeInTheDocument();
    expect(screen.queryByText(/\[fonte:/)).not.toBeInTheDocument();
  });

  it("o cabeçalho leva a conta do caderno", () => {
    const props = MODULOS["cabecalho-da-consulta"].adapter(entrada(DADOS)) as { leadNote?: string };
    expect(props.leadNote).toBe("3 perguntas · 2 com fonte · 1 escalada");
  });

  it("bloco sem dado some", () => {
    expect(desenhar("divergencias-entre-documentos", DADOS)).toBeNull();
    expect(desenhar("lacunas-de-conhecimento", { ...DADOS, lacunas: [] })).toBeNull();
  });
});
