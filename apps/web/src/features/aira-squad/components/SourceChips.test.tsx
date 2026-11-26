import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import type { ReadoutFonte } from "../lib/squad-engine";
import { refsDoTexto } from "../lib/readout";
import { FontesProvider, SourceChips } from "./SourceChips";
import { ReadoutPrintContext } from "./readout-print-context";
import { DocumentoDoClienteContext } from "../lib/documentos-do-cliente";
import { AnexoDaSessaoContext, type AnexoDaRef } from "../lib/anexos-da-sessao";

const getKnowledgeSlice = vi.fn();
vi.mock("../lib/squad-engine", () => ({
  getKnowledgeSlice: (...args: unknown[]) => getKnowledgeSlice(...args),
}));

/* O chip busca com o token da sessão e o cliente selecionado (convenção da suíte:
   o `AuthProvider` real chama `/auth/refresh`, então ele é substituído). */
const useAuth = vi.fn(() => ({ accessToken: "fake-token" }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => useAuth(),
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: "cliente-selecionado" }),
}));

function fonte(over: Partial<ReadoutFonte> = {}): ReadoutFonte {
  return {
    id: "setor-financeiro-comportamento-pme-md",
    rotulo: "Comportamento do Cliente PME",
    ref: "setor-financeiro/comportamento-pme.md",
    dossie: "setor-financeiro",
    arquivo: "comportamento-pme.md",
    tipo: "dossie",
    ancora: "01-setor-usuario",
    ...over,
  };
}

beforeEach(() => {
  getKnowledgeSlice.mockReset();
  useAuth.mockReset();
  useAuth.mockImplementation(() => ({ accessToken: "fake-token" }));
});

/* ── o que vira chip ───────────────────────────────────────────────────────── */

describe("refsDoTexto — só documento vira chip", () => {
  it("colhe a ref de dossiê citada na frase", () => {
    expect(
      refsDoTexto("Ticket médio de R$ 515 [fonte: setor-financeiro/seguros.md] no canal."),
    ).toEqual(["setor-financeiro/seguros.md"]);
  });

  it("desdobra a tag composta, onde a segunda repete o prefixo", () => {
    expect(
      refsDoTexto("x [fonte: setor-financeiro/a.md; fonte: setor-financeiro/b.md]"),
    ).toEqual(["setor-financeiro/a.md", "setor-financeiro/b.md"]);
  });

  it("não repete a mesma fonte citada duas vezes no mesmo trecho", () => {
    expect(refsDoTexto("a [fonte: d/x.md] e b [fonte: d/x.md]")).toEqual(["d/x.md"]);
  });

  it("DESCARTA citação que não é documento", () => {
    /* A lista de fim de página enchia com estas: nomes de conceito seguidos do
       papel de quem escreveu, G-ids, rótulos de fase. Não há documento para
       abrir, e enfileirá-las lia como alucinação. */
    expect(refsDoTexto("x [fonte: G2, partnership specialist]")).toEqual([]);
    expect(refsDoTexto("x [fonte: Priorização, Eliminados pela lente Regulatória]")).toEqual([]);
    expect(refsDoTexto("x [premissa: banco médio]")).toEqual([]);
    expect(refsDoTexto("texto sem tag nenhuma")).toEqual([]);
  });
});

/* ── o chip ────────────────────────────────────────────────────────────────── */

describe("SourceChips", () => {
  it("não renderiza nada quando o trecho não cita documento", () => {
    const { container } = render(<SourceChips refs={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("traz o INÍCIO do título, cortado por largura e não por caractere", () => {
    /* O nome inteiro ocupava a linha e empurrava o texto; nada de nome dizia
       menos ainda. O chip mostra o começo do título e o CSS corta o resto — por
       isso a string chega inteira ao DOM, com `truncate` e uma largura máxima. */
    render(<SourceChips refs={["setor-financeiro/comportamento-pme.md"]} fontes={[fonte()]} />);

    const chip = screen.getByRole("button");
    expect(chip).toHaveTextContent("Comportamento do Cliente PME");
    const rotulo = chip.querySelector("span");
    expect(rotulo?.className).toContain("truncate");
    expect(chip.className).toMatch(/max-w-/);
  });

  it("com mais de uma fonte mostra o primeiro título e quantas sobram", () => {
    render(<SourceChips refs={["d/a.md", "d/b.md", "d/c.md"]} />);
    const chip = screen.getByRole("button");
    expect(chip).toHaveTextContent("a.md");
    expect(chip).toHaveTextContent("+2");
  });

  it("clicar no chip NÃO alcança o card que o hospeda", () => {
    /* O chip mora dentro de um `ExpandableCard`, que é um role="button" com
       onClick de alternância no elemento inteiro. Sem parar a propagação o card
       fechava no mesmo clique, a linha do chip entrava em `hidden`, e o Radix —
       sem gatilho para medir — jogava o popover no canto da página. Os dois
       defeitos relatados eram este um. */
    const noCard = vi.fn();
    render(
      <div role="button" tabIndex={0} onClick={noCard} onKeyDown={noCard}>
        <SourceChips refs={["d/a.md"]} />
      </div>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Fonte:/ }));
    expect(noCard).not.toHaveBeenCalled();
  });

  it("ao clicar abre popover com o nome, o caminho e o início do documento", async () => {
    getKnowledgeSlice.mockResolvedValue({
      ref: "setor-financeiro/comportamento-pme.md",
      titulo: "Comportamento do Cliente PME",
      markdown: "---\nname: x\n---\n\n# Título\n\n| a | b |\n\nCorpo real da slice.",
    });
    render(<SourceChips refs={["setor-financeiro/comportamento-pme.md"]} fontes={[fonte()]} />);

    fireEvent.click(screen.getByRole("button"));

    await waitFor(() => expect(screen.getByText("Corpo real da slice.")).toBeInTheDocument());
    // Com token e tenant: a rota do v4 exige JWT e lê a slice no acervo do tenant. Sem
    // eles, toda fonte aparecia como "não encontrada" (o bug de `SourceChips.tsx:96`).
    expect(getKnowledgeSlice).toHaveBeenCalledWith(
      "setor-financeiro",
      "comportamento-pme.md",
      "fake-token",
      "cliente-selecionado",
    );
    // Frontmatter, título e tabela não dizem nada fora de contexto e ficam fora.
    expect(screen.queryByText(/name: x/)).not.toBeInTheDocument();
    expect(screen.queryByText("Título")).not.toBeInTheDocument();
    // O caminho aparece: é o que permite achar a slice fora do app.
    expect(screen.getByText("setor-financeiro/comportamento-pme.md")).toBeInTheDocument();
  });

  it("não busca o documento antes do clique", () => {
    render(<SourceChips refs={["setor-financeiro/comportamento-pme.md"]} fontes={[fonte()]} />);
    expect(getKnowledgeSlice).not.toHaveBeenCalled();
  });

  /* O documento do cliente mora no banco, não no disco do acervo: o chip o abre pela pasta
     do cliente (spec 2026-10-20-anexos). Antes, dizia que a fonte não existia. */
  it("a fonte do cliente abre o documento da pasta dele, sem ir ao acervo", async () => {
    const abrir = vi.fn(async () => ({ titulo: "Briefing do gerente", markdown: "# Briefing\n\nA renovação caiu 8%." }));
    render(
      <DocumentoDoClienteContext.Provider value={abrir}>
        <SourceChips refs={["cliente/briefing-do-gerente.md"]} />
      </DocumentoDoClienteContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("A renovação caiu 8%.")).toBeInTheDocument());
    expect(abrir).toHaveBeenCalledWith("briefing-do-gerente.md");
    expect(getKnowledgeSlice).not.toHaveBeenCalled();
  });

  /* Com dossiês o motor cita `cliente/<dossie>/<documento>.md` (spec 2026-10-20 §10.1). */
  it("documento de um dossiê do cliente: abre pelo caminho inteiro depois de cliente/", async () => {
    const abrir = vi.fn(async () => ({ titulo: "Ata", markdown: "A ata da reunião." }));
    render(
      <DocumentoDoClienteContext.Provider value={abrir}>
        <SourceChips refs={["cliente/operacao-de-emissao/ata.md"]} />
      </DocumentoDoClienteContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("A ata da reunião.")).toBeInTheDocument());
    expect(abrir).toHaveBeenCalledWith("operacao-de-emissao/ata.md");
  });

  it("documento do cliente que saiu da pasta: diz isso, e não fala de acervo", async () => {
    render(
      <DocumentoDoClienteContext.Provider value={async () => null}>
        <SourceChips refs={["cliente/antigo.md"]} />
      </DocumentoDoClienteContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() =>
      expect(
        screen.getByText("Este documento não está mais nos documentos do cliente. A citação ficou no texto."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/no acervo/)).not.toBeInTheDocument();
  });

  it("sem a pasta do cliente à mão, diz que não abriu, sem ir ao acervo", async () => {
    render(<SourceChips refs={["cliente/briefing-do-gerente.md"]} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() =>
      expect(
        screen.getByText("Não foi possível abrir este documento do cliente. A citação ficou no texto."),
      ).toBeInTheDocument(),
    );
    expect(getKnowledgeSlice).not.toHaveBeenCalled();
  });

  it("diz que não há documento quando a fonte não existe no acervo", async () => {
    // Fonte citada e inexistente é resultado conhecido (a régua de fonte do
    // gate mede exatamente isso). Sumir esconderia informação sobre a
    // qualidade da resposta.
    getKnowledgeSlice.mockRejectedValue(new Error("squad-engine respondeu 404"));
    render(<SourceChips refs={["setor-financeiro/inventada.md"]} />);

    fireEvent.click(screen.getByRole("button"));

    await waitFor(() =>
      expect(screen.getByText(/não encontrou esta fonte no acervo/i)).toBeInTheDocument(),
    );
  });

  it("na impressão não vira chip nem pede o token", () => {
    /* O `printDeliverable` monta o entregável num root à parte, fora do
       `AuthProvider`: lá o `useAuth` real levanta. O chip não existe no papel, e
       o corte tem de vir antes do hook, senão a impressão cai. */
    useAuth.mockImplementation(() => {
      throw new Error("useAuth must be used within an AuthProvider");
    });
    const { container } = render(
      <ReadoutPrintContext.Provider value={true}>
        <SourceChips refs={["setor-financeiro/comportamento-pme.md"]} />
      </ReadoutPrintContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
    expect(useAuth).not.toHaveBeenCalled();
  });

  it("resolve o rótulo pelo inventário do contexto, sem prop", () => {
    render(
      <FontesProvider fontes={[fonte()]}>
        <SourceChips refs={["setor-financeiro/comportamento-pme.md"]} />
      </FontesProvider>,
    );
    expect(screen.getByRole("button")).toHaveAccessibleName(/Comportamento do Cliente PME/);
  });

  it("sem inventário cai no nome do arquivo, e não quebra", () => {
    render(<SourceChips refs={["setor-financeiro/orfa.md"]} />);
    expect(screen.getByRole("button")).toHaveAccessibleName(/orfa\.md/);
  });
});

/* O anexo da sessão citado no entregável (`anexos/<arquivo>.md`): o motor o põe no catálogo
   para o agente abrir quando precisar, mas ele não é dossiê. Até 21/10 o chip o procurava
   no acervo e dizia que a fonte não existia. */
describe("SourceChips — anexo da sessão", () => {
  const sala =
    (texto: string | null): AnexoDaRef =>
    (ref) =>
      ref === "anexos/pesquisa-de-campo.md" ? { nome: "Pesquisa de campo.md", texto: async () => texto } : null;

  it("abre o anexo pela sala: o nome dele, sem caminho, e o início do texto", async () => {
    render(
      <AnexoDaSessaoContext.Provider value={sala("# Campo\n\nAbandono de 31% no passo 3.")}>
        <SourceChips refs={["anexos/pesquisa-de-campo.md"]} />
      </AnexoDaSessaoContext.Provider>,
    );
    expect(screen.getByRole("button")).toHaveAccessibleName("Fonte: Pesquisa de campo.md");
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Abandono de 31% no passo 3.")).toBeInTheDocument());
    expect(screen.getByText("Anexo da sessão")).toBeInTheDocument();
    expect(screen.getByText("Início do anexo")).toBeInTheDocument();
    expect(screen.queryByText("anexos/pesquisa-de-campo.md")).not.toBeInTheDocument();
    expect(getKnowledgeSlice).not.toHaveBeenCalled();
  });

  it("sem o texto no navegador, diz isso, e não fala de acervo", async () => {
    render(
      <AnexoDaSessaoContext.Provider value={sala(null)}>
        <SourceChips refs={["anexos/pesquisa-de-campo.md"]} />
      </AnexoDaSessaoContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() =>
      expect(
        screen.getByText("O texto do anexo não está neste navegador. A citação ficou no texto."),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/no acervo/)).not.toBeInTheDocument();
  });

  it("fora da sala, ainda reconhece o anexo pela pasta, sem ir ao acervo", async () => {
    render(<SourceChips refs={["anexos/pesquisa-de-campo.md"]} />);
    expect(screen.getByRole("button")).toHaveAccessibleName("Fonte: pesquisa-de-campo.md");
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByText("Anexo da sessão")).toBeInTheDocument());
    expect(screen.queryByText(/no acervo/)).not.toBeInTheDocument();
    expect(getKnowledgeSlice).not.toHaveBeenCalled();
  });

  it("o anexo citado vira chip como qualquer documento", () => {
    expect(refsDoTexto("Abandono de 31% [fonte: anexos/pesquisa-de-campo.md].")).toEqual([
      "anexos/pesquisa-de-campo.md",
    ]);
  });
});
