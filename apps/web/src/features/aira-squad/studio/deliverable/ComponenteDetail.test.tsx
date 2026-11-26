import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { loadModulosCorpus, type ModulosCorpus } from "../lib/modulos";
import { StudioProvider } from "../lib/studio-store";
import { ComponenteDetail } from "./ComponenteDetail";

/* A ficha sobre o corpus real (`modulos-corpus.json`): os prompts são os dois
   arquivos da pasta do módulo, e o texto é o do arquivo, não um reconstruído. */
const corpus = loadModulosCorpus();

function renderFicha({
  c = corpus,
  slug = "cabecalho-da-ideacao",
  loja = false,
  onEditandoChange,
}: {
  c?: ModulosCorpus;
  slug?: string;
  loja?: boolean;
  onEditandoChange?: (editando: boolean) => void;
} = {}) {
  const ficha = (
    <ComponenteDetail slug={slug} corpus={c} onEditandoChange={onEditandoChange} />
  );
  const envolver = (no: ReactNode) => (loja ? <StudioProvider>{no}</StudioProvider> : no);
  return render(envolver(ficha));
}

const bloco = (nome: string) => screen.getByRole("article", { name: nome });

describe("ComponenteDetail, prompts", () => {
  it("empilha modulo.yaml e contrato.json, fechados, com baixar e copiar", () => {
    renderFicha();
    const pilha = screen.getByRole("heading", { name: /Prompts/ }).closest("section") ?? document.body;
    expect(within(pilha).getByText("2 arquivos")).toBeInTheDocument();
    expect(within(bloco("contrato.json")).getByRole("button", { name: "Baixar" })).toBeInTheDocument();
    expect(within(bloco("contrato.json")).getByRole("button", { name: "Copiar" })).toBeInTheDocument();
    expect(within(bloco("modulo.yaml")).getByRole("button", { name: "Expandir" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("abrir o contrato mostra o texto do arquivo do corpus", async () => {
    renderFicha();
    await userEvent.click(within(bloco("contrato.json")).getByRole("button", { name: "Expandir" }));
    expect(within(bloco("contrato.json")).getByText(/Título curto e neutro do tema da sessão/)).toBeInTheDocument();
  });

  it("o clique em qualquer ponto do cabeçalho abre e fecha o bloco", () => {
    renderFicha();
    fireEvent.click(within(bloco("contrato.json")).getByText("contrato.json"));
    expect(within(bloco("contrato.json")).getByRole("button", { name: "Recolher" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(within(bloco("contrato.json")).getByText("4 linhas"));
    expect(within(bloco("contrato.json")).getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("sem os arquivos na fixture, a pilha não aparece", () => {
    const { arquivos: _, ...semArquivos } = corpus.modulos["cabecalho-da-ideacao"];
    renderFicha({ c: { ...corpus, modulos: { ...corpus.modulos, "cabecalho-da-ideacao": semArquivos } } });
    expect(screen.queryByRole("article", { name: "contrato.json" })).toBeNull();
  });
});

describe("ComponenteDetail, editar e salvar", () => {
  it("fora da loja do estúdio a ficha só lê: sem Editar", () => {
    renderFicha();
    expect(within(bloco("contrato.json")).queryByRole("button", { name: "Editar" })).toBeNull();
  });

  it("Editar abre o bloco para escrita e vira Salvar; salvar redesenha a prévia", async () => {
    const onEditandoChange = vi.fn();
    renderFicha({ loja: true, onEditandoChange });
    const contrato = bloco("contrato.json");

    await userEvent.click(within(contrato).getByRole("button", { name: "Editar" }));
    expect(onEditandoChange).toHaveBeenLastCalledWith(true);
    const campo = within(contrato).getByRole("textbox", { name: "Código de contrato.json" });
    fireEvent.change(campo, {
      target: { value: '{\n  "titulo": "Novo título do tema",\n  "problem_statement_hmw": "Como podemos testar?"\n}' },
    });
    await userEvent.click(within(contrato).getByRole("button", { name: "Salvar" }));

    expect(onEditandoChange).toHaveBeenLastCalledWith(false);
    expect(within(contrato).getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(within(contrato).queryByRole("textbox")).toBeNull();
    // A prévia lê o contrato salvo.
    expect(screen.getAllByText("Novo título do tema").length).toBeGreaterThan(0);
  });

  it("JSON quebrado não salva: a faixa de erro aparece e o bloco segue em edição", async () => {
    renderFicha({ loja: true });
    const contrato = bloco("contrato.json");
    await userEvent.click(within(contrato).getByRole("button", { name: "Editar" }));
    fireEvent.change(within(contrato).getByRole("textbox"), { target: { value: '{ "titulo": ' } });
    await userEvent.click(within(contrato).getByRole("button", { name: "Salvar" }));

    expect(within(contrato).getByRole("alert")).toHaveTextContent("JSON inválido. Confira as vírgulas e as aspas.");
    expect(within(contrato).getByRole("button", { name: "Salvar" })).toBeInTheDocument();
  });
});
