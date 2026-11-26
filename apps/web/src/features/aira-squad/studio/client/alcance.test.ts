import { describe, expect, it } from "vitest";
import { fraseDeAlcance } from "./alcance";

const SQUADS = [
  { slug: "s1", nome: "Diagnóstico & Ideação" },
  { slug: "s2", nome: "Ideação da solução" },
  { slug: "s3", nome: "Tendências" },
];

/* As frases da spec 2026-10-19 §5.3: número e nomes em todo editor. O nome do
   cliente entra sem artigo, porque o gênero dele não se sabe. */
describe("fraseDeAlcance", () => {
  /* Curta e sem os nomes dos squads (20/10): com 14 squads a lista ocupava o editor. */
  it("diretrizes do cliente: valem em todo squad dele, sem listar os squads", () => {
    expect(fraseDeAlcance("cliente", { cliente: "Autocompara", squads: SQUADS })).toBe(
      "Valem para todos os squads de Autocompara.",
    );
    expect(fraseDeAlcance("cliente", { cliente: "Autocompara", squads: SQUADS.slice(0, 1) })).toBe(
      "Valem para todos os squads de Autocompara.",
    );
    expect(fraseDeAlcance("cliente", { cliente: "Autocompara", squads: [] })).toBe(
      "Valem quando um squad rodar para Autocompara.",
    );
  });

  it("documentos do cliente: quem pode consultar", () => {
    /* Sem o número (21/10): a conta do resumo não batia com a da seção Squads. */
    expect(fraseDeAlcance("documentos", { cliente: "Autocompara", squads: SQUADS })).toBe(
      "Os agentes de todos os squads de Autocompara podem consultar estes documentos em qualquer sessão.",
    );
    expect(fraseDeAlcance("documentos", { cliente: "Autocompara", squads: SQUADS.slice(0, 1) })).toBe(
      "Os agentes do squad Diagnóstico & Ideação podem consultar estes documentos em qualquer sessão.",
    );
    expect(fraseDeAlcance("documentos", { cliente: "Autocompara", squads: [] })).toBe(
      "Nenhum squad roda para Autocompara ainda: os documentos ficam à espera de um.",
    );
  });

  it("documento: o alcance fala de um documento só", () => {
    expect(fraseDeAlcance("documento", { cliente: "Autocompara", squads: SQUADS })).toBe(
      "Os agentes de todos os squads de Autocompara podem consultar este documento em qualquer sessão.",
    );
    expect(fraseDeAlcance("documento", { cliente: "Autocompara", squads: SQUADS.slice(0, 1) })).toBe(
      "Os agentes do squad Diagnóstico & Ideação podem consultar este documento em qualquer sessão.",
    );
    expect(fraseDeAlcance("documento", { cliente: "Autocompara", squads: [] })).toBe(
      "Nenhum squad roda para Autocompara ainda: o documento fica à espera de um.",
    );
  });

  it("a camada do squad diz que só vale nele e vence em conflito", () => {
    expect(
      fraseDeAlcance("squad", { cliente: "Autocompara", squads: SQUADS, squadNome: "Diagnóstico & Ideação" }),
    ).toBe(
      "Só no Diagnóstico & Ideação, somadas às diretrizes gerais de Autocompara. Em conflito, estas valem.",
    );
  });

  it("o complemento diz a quem chega, e que vence o acervo em conflito (spec 2026-10-20 §5.3)", () => {
    const base = { cliente: "Autocompara", squads: SQUADS };
    expect(fraseDeAlcance("complemento", { ...base, leitores: [] })).toBe(
      "Nenhum agente dos squads de Autocompara abre este documento: o complemento não chega a ninguém.",
    );
    expect(fraseDeAlcance("complemento", { ...base, leitores: ["Diretor Financeiro (CFO)"] })).toBe(
      "Chega ao agente Diretor Financeiro (CFO) junto com este documento, nos squads de Autocompara. Em conflito com o texto do acervo, o complemento vale.",
    );
    expect(
      fraseDeAlcance("complemento", { ...base, leitores: ["Diretor Financeiro (CFO)", "Analista de Mercado", "Pesquisador de Design"] }),
    ).toBe(
      "Chega aos 3 agentes que abrem este documento nos squads de Autocompara (Diretor Financeiro (CFO), Analista de Mercado e Pesquisador de Design). Em conflito com o texto do acervo, o complemento vale.",
    );
  });

  it("a camada do agente diz para quem e em quantos squads", () => {
    const base = { cliente: "Autocompara", squads: SQUADS, agenteNome: "Diretor Financeiro (CFO)" };
    expect(fraseDeAlcance("agente", { ...base, agenteSquads: 2 })).toBe(
      "Só para o agente Diretor Financeiro (CFO), nos 2 squads de Autocompara em que atua. Em conflito com as diretrizes gerais de Autocompara, estas valem.",
    );
    expect(fraseDeAlcance("agente", { ...base, agenteSquads: 1 })).toBe(
      "Só para o agente Diretor Financeiro (CFO), no squad de Autocompara em que atua. Em conflito com as diretrizes gerais de Autocompara, estas valem.",
    );
  });
});
