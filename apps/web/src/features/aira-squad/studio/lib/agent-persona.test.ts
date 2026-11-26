import { describe, expect, it } from "vitest";

import {
  SECAO_PONTO_DE_VISTA,
  SECAO_RACIOCINIO,
  comPerspectiva,
  comSecaoDaPersona,
  perspectivaDoAgente,
  secaoDaPersona,
} from "./agent-persona";
import { loadStudioCorpus } from "./studio-fixture";

const CARD = [
  "# Analista",
  "",
  "Você é o analista.",
  "",
  "## Sua lente",
  "",
  "- **Prioriza:** números.",
  "",
  "## Como você participa, por modo de trabalho",
  "",
  "| Modo | Comportamento |",
  "",
  "## Seu processo padrão",
  "",
  "1. Dimensione.",
  "2. Declare premissas.",
  "",
  "## Seus instrumentos",
  "",
  "- market-sizing",
  "",
].join("\n");

describe("agent-persona", () => {
  it("lê o corpo das duas seções, sem título e sem bordas em branco", () => {
    expect(perspectivaDoAgente(CARD)).toEqual({
      pointOfView: "- **Prioriza:** números.",
      reasoning: "1. Dimensione.\n2. Declare premissas.",
    });
    expect(secaoDaPersona(CARD, "Seção que não existe")).toBe("");
  });

  it("corpo igual devolve o card intacto, byte a byte", () => {
    const mesma = comPerspectiva(CARD, perspectivaDoAgente(CARD));
    expect(mesma).toBe(CARD);
  });

  it("troca só a seção pedida e preserva as vizinhas", () => {
    const novo = comSecaoDaPersona(CARD, SECAO_RACIOCINIO, "1. Leia o briefing.");
    expect(secaoDaPersona(novo, SECAO_RACIOCINIO)).toBe("1. Leia o briefing.");
    expect(secaoDaPersona(novo, SECAO_PONTO_DE_VISTA)).toBe("- **Prioriza:** números.");
    expect(secaoDaPersona(novo, "Seus instrumentos")).toBe("- market-sizing");
  });

  it("corpo vazio tira a seção inteira, título incluído", () => {
    const sem = comSecaoDaPersona(CARD, SECAO_PONTO_DE_VISTA, "  ");
    expect(sem).not.toContain("## Sua lente");
    expect(secaoDaPersona(sem, "Como você participa, por modo de trabalho")).toBe(
      "| Modo | Comportamento |",
    );
  });

  it("seção ausente nasce na posição do card, antes das declarações do motor", () => {
    const semRaciocinio = comSecaoDaPersona(CARD, SECAO_RACIOCINIO, "");
    const devolvido = comSecaoDaPersona(semRaciocinio, SECAO_RACIOCINIO, "1. Pense.");
    expect(devolvido.indexOf("## Seu processo padrão")).toBeLessThan(
      devolvido.indexOf("## Seus instrumentos"),
    );
    expect(devolvido.indexOf("## Seu processo padrão")).toBeGreaterThan(
      devolvido.indexOf("## Como você participa"),
    );
  });

  it("card vazio (agente recém-criado) ganha as seções em ordem", () => {
    const card = comPerspectiva("", { pointOfView: "- Olha o risco.", reasoning: "1. Liste." });
    expect(card.indexOf("## Sua lente")).toBe(0);
    expect(perspectivaDoAgente(card)).toEqual({
      pointOfView: "- Olha o risco.",
      reasoning: "1. Liste.",
    });
  });

  it("um `## ` dentro de bloco de código não abre seção", () => {
    const comCodigo = CARD.replace(
      "1. Dimensione.",
      "1. Dimensione.\n```md\n## Seus instrumentos\n```",
    );
    expect(secaoDaPersona(comCodigo, SECAO_RACIOCINIO)).toContain("```md");
  });

  it("lê as seções dos agentes reais da fixture", () => {
    const { agents } = loadStudioCorpus();
    const comLente = agents.filter((a) => perspectivaDoAgente(a.persona).pointOfView !== "");
    const comProcesso = agents.filter((a) => perspectivaDoAgente(a.persona).reasoning !== "");
    expect(comLente.length).toBeGreaterThanOrEqual(22);
    expect(comProcesso.length).toBeGreaterThanOrEqual(17);
    for (const a of agents) {
      expect(comPerspectiva(a.persona, perspectivaDoAgente(a.persona))).toBe(a.persona);
    }
  });
});
