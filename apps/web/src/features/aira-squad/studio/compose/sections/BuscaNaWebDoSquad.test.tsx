import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  BuscaNaWebDoSquad,
  FontesDaWeb,
  buscaNaWebPorPadrao,
  comBuscaNaWebPorPadrao,
  comPoliticaDeFonte,
  dominioValido,
  normalizarDominio,
  politicaDeFonte,
} from "./BuscaNaWebDoSquad";
import { loadStudioCorpus } from "../../lib/studio-fixture";
import type { StudioSquad } from "../../lib/studio-types";

/* A busca na web do SQUAD (spec 2026-10-19 §10.4.1): a política de fonte no bloco 2.
   O padrão das fases novas (`webByDefault`) segue lido e escrito pelos helpers, mas
   nenhuma tela o liga desde 21/10. */

const base: StudioSquad = loadStudioCorpus().squads[0];

describe("buscaNaWebPorPadrao / comBuscaNaWebPorPadrao", () => {
  it("ausente e null são não; ligar grava true e desligar volta a null", () => {
    expect(buscaNaWebPorPadrao(base)).toBe(false);
    expect(buscaNaWebPorPadrao({ ...base, webByDefault: null })).toBe(false);
    const ligado = comBuscaNaWebPorPadrao(base, true);
    expect(ligado.webByDefault).toBe(true);
    expect(comBuscaNaWebPorPadrao(ligado, false).webByDefault).toBeNull();
  });
});

describe("politicaDeFonte / comPoliticaDeFonte", () => {
  it("sem política a forma cheia é vazia, e gravar o vazio devolve null", () => {
    expect(politicaDeFonte(base)).toEqual({ domains: [], citeUrl: false });
    expect(comPoliticaDeFonte(base, { domains: [], citeUrl: false }).sourcePolicy).toBeNull();
  });

  it("normaliza os sites ao gravar: sem esquema, caminho nem porta, em minúsculo", () => {
    const com = comPoliticaDeFonte(base, {
      domains: ["https://www.BCB.gov.br/estabilidade", "anbima.com.br:443", "  ", "cvm.gov.br/"],
      citeUrl: true,
    });
    expect(com.sourcePolicy).toEqual({
      domains: ["www.bcb.gov.br", "anbima.com.br", "cvm.gov.br"],
      citeUrl: true,
    });
  });
});

describe("normalizarDominio / dominioValido", () => {
  it("aceita um host com ponto e recusa caminho, espaço e hífen nas pontas", () => {
    expect(normalizarDominio("HTTP://Exemplo.com/a?b#c")).toBe("exemplo.com");
    expect(dominioValido("bcb.gov.br")).toBe(true);
    expect(dominioValido("exemplo")).toBe(false);
    expect(dominioValido("exemplo .com")).toBe(false);
    expect(dominioValido("-exemplo.com")).toBe(false);
    expect(dominioValido("exemplo.com-")).toBe(false);
  });
});

describe("BuscaNaWebDoSquad", () => {
  /* Sem interruptor (desde 21/10): só a lista de sites, um por linha, com o
     Adicionar das Regras do squad, e a citação. */
  it("é a lista de sites com Adicionar e a citação, sem o interruptor das fases novas", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BuscaNaWebDoSquad squad={base} onChange={onChange} />);

    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByText("Buscar na web nas fases novas")).not.toBeInTheDocument();
    expect(screen.getByText("Sites de pesquisa")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "As opções que cada agente pode marcar na busca da fase, além de qualquer fonte pública.",
      }),
    ).toBeInTheDocument();

    const campo = screen.getByRole("textbox", { name: "Novo site de pesquisa" });
    expect(screen.getByRole("button", { name: "Adicionar site" })).toBeDisabled();
    await user.type(campo, "https://www.BCB.gov.br/x");
    await user.click(screen.getByRole("button", { name: "Adicionar site" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0](base).sourcePolicy).toEqual({
      domains: ["www.bcb.gov.br"],
      citeUrl: false,
    });
    expect(campo).toHaveValue("");

    await user.click(screen.getByRole("checkbox", { name: "Citar a URL de cada fonte no entregável" }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0](base).sourcePolicy).toEqual({ domains: [], citeUrl: true });
  });

  it("cada site é uma linha com o remover; o que não é host fica no campo com o aviso", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const squad: StudioSquad = { ...base, sourcePolicy: { domains: ["bcb.gov.br", "anbima.com.br"], citeUrl: false } };
    render(<BuscaNaWebDoSquad squad={squad} onChange={onChange} />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["bcb.gov.br", "anbima.com.br"]);

    await user.click(screen.getByRole("button", { name: "Remover bcb.gov.br" }));
    expect(onChange.mock.calls[0][0](squad).sourcePolicy).toEqual({ domains: ["anbima.com.br"], citeUrl: false });

    const campo = screen.getByRole("textbox", { name: "Novo site de pesquisa" });
    await user.type(campo, "sem ponto{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("Escreva só o endereço do site, como bcb.gov.br.");
    expect(campo).toHaveValue("sem ponto");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("FontesDaWeb", () => {
  it("sem fase que busca e sem política não desenha nada", () => {
    const { container } = render(<FontesDaWeb politica={{ domains: [], citeUrl: false }} fasesQueBuscam={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("diz quantas fases buscam, os sites e a citação", () => {
    render(
      <FontesDaWeb politica={{ domains: ["bcb.gov.br", "anbima.com.br"], citeUrl: true }} fasesQueBuscam={2} />,
    );
    expect(
      screen.getByText("2 fases buscam na web · Sites: bcb.gov.br, anbima.com.br · Cita a URL de cada fonte"),
    ).toBeInTheDocument();
  });

  it("com política e nenhuma fase, diz que nenhuma busca e vale qualquer site", () => {
    render(<FontesDaWeb politica={{ domains: [], citeUrl: true }} fasesQueBuscam={0} />);
    expect(
      screen.getByText("Nenhuma fase busca na web · Qualquer site · Cita a URL de cada fonte"),
    ).toBeInTheDocument();
  });
});
