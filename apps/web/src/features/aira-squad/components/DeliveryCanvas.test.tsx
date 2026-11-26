import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { ProcessFilesView } from "./DeliveryCanvas";
import { squadExpertIds, squadProcessDocs } from "../lib/squad";
import { MOCK_EXPERTS, MOCK_SQUADS } from "@/mocks";

/* Caminho mock do canvas (motor desligado): mesma anatomia do SquadFilesView —
   árvore de 260px + leitura — então o motion da troca de abas é o mesmo e
   precisa da mesma garantia: a árvore anima, não monta do nada. */

const squad = MOCK_SQUADS[0];
const process = squadProcessDocs(squad, MOCK_EXPERTS, squadExpertIds(squad));

/** Wrapper animado da árvore — é nele que a largura (0 ↔ 260px) transiciona. */
const treeWrapper = (c: HTMLElement) => c.querySelector(".transition-\\[width\\]");

describe("ProcessFilesView — árvore desliza entre as abas", () => {
  it("na aba Arquivos a árvore ocupa os 260px", () => {
    const { container } = render(
      <ProcessFilesView squad={squad} process={process} tab="files" />,
    );
    expect(treeWrapper(container)).toHaveClass("w-[260px]");
  });

  it("na aba Entregável a árvore recolhe pra 0 e o documento assume o corpo", () => {
    const { container } = render(
      <ProcessFilesView
        squad={squad}
        process={process}
        tab="deliverable"
        readoutSlot={<p>entregável final aqui</p>}
      />,
    );
    expect(treeWrapper(container)).toHaveClass("w-0");
    expect(screen.getByText("entregável final aqui")).toBeInTheDocument();
  });

  it("mantém a árvore montada nas duas abas — é o que deixa a largura animar", () => {
    const { container, rerender } = render(
      <ProcessFilesView squad={squad} process={process} tab="files" />,
    );
    // o nome do expert também aparece no painel de leitura, então a busca é
    // escopada na árvore — é lá que ele precisa sobreviver à troca de aba
    const naArvore = (nome: string) =>
      within(treeWrapper(container) as HTMLElement).queryAllByText(nome).length;
    const umExpert = process[0].expert.name;
    expect(naArvore(umExpert)).toBeGreaterThan(0);

    rerender(
      <ProcessFilesView
        squad={squad}
        process={process}
        tab="deliverable"
        readoutSlot={<p>entregável final aqui</p>}
      />,
    );
    // recolhida, mas no DOM: desmontar aqui faria a árvore aparecer do nada na volta
    expect(naArvore(umExpert)).toBeGreaterThan(0);
    expect(treeWrapper(container)).toHaveClass("w-0");
    // e fora do foco/leitor de tela enquanto está recolhida
    expect(treeWrapper(container)).toHaveAttribute("inert");
  });

  it("sessão sem arquivos de processo não abre a árvore", () => {
    const { container } = render(<ProcessFilesView squad={squad} process={[]} tab="files" />);
    expect(treeWrapper(container)).toHaveClass("w-0");
    expect(screen.getByText("Nenhum arquivo de processo nesta sessão.")).toBeInTheDocument();
  });
});
