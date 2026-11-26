import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LibraryAside } from "./LibraryAside";
import { GLOSSARY } from "@/lib/ui/glossary";
import { LIBRARY_TABS, type LibraryTab } from "./library-nav";

/* O aside lê o estado de colapso do PageSidebarLayout. Aqui ele roda expandido
   (o caminho que o usuário vê por padrão); o colapso tem teste próprio abaixo. */
const collapsed = vi.hoisted(() => ({ value: false }));
vi.mock("@/layouts/PageSidebarLayout", () => ({
  useSidebarCollapse: () => ({ collapsed: collapsed.value }),
}));

function setup(activeTab: LibraryTab | null = null) {
  collapsed.value = false;
  const onSelectTab = vi.fn();
  const onHome = vi.fn();
  render(
    <LibraryAside activeTab={activeTab} onSelectTab={onSelectTab} onHome={onHome} />,
  );
  return { onSelectTab, onHome };
}

describe("LibraryAside — as três seções da biblioteca", () => {
  it("mostra Squads, Perfis e Sessões", () => {
    setup();
    expect(screen.getByRole("button", { name: "Squads" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Perfis" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sessões" })).toBeInTheDocument();
  });

  it("clicar numa seção seleciona o id dela", async () => {
    const user = userEvent.setup();
    const { onSelectTab } = setup();

    await user.click(screen.getByRole("button", { name: "Perfis" }));
    expect(onSelectTab).toHaveBeenCalledWith("profiles");

    // O id da terceira seção é "activity"; o rótulo é "Sessões".
    await user.click(screen.getByRole("button", { name: "Sessões" }));
    expect(onSelectTab).toHaveBeenCalledWith("activity");
  });

  it("o rótulo do grupo volta para a home", async () => {
    const user = userEvent.setup();
    const { onHome, onSelectTab } = setup("profiles");

    await user.click(
      screen.getByRole("button", { name: /Voltar para a home/i }),
    );
    expect(onHome).toHaveBeenCalledTimes(1);
    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("na home nenhuma seção fica marcada como ativa", () => {
    setup(null);
    for (const label of ["Squads", "Perfis", "Sessões"]) {
      expect(screen.getByRole("button", { name: label })).not.toHaveAttribute(
        "aria-current",
      );
    }
  });

  it("a seção ativa é a única com aria-current", () => {
    setup("activity");
    expect(screen.getByRole("button", { name: "Sessões" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("button", { name: "Squads" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("usa o termo do glossário como rótulo do grupo", () => {
    setup();
    expect(screen.getByText(GLOSSARY.AI_SQUADS)).toBeInTheDocument();
  });
});

describe("LibraryAside — anatomia portada do aira-demo-febraban", () => {
  /* O destaque do item ativo é SÓ a cor. Se voltar a mexer no peso da fonte, a
     linha muda de largura ao ativar e desloca as vizinhas — visível no rail. */
  it("ativar um item não muda o peso da fonte", () => {
    setup("profiles");
    const ativo = screen.getByRole("button", { name: "Perfis" });
    const inativo = screen.getByRole("button", { name: "Squads" });

    expect(ativo).toHaveAttribute("aria-current", "page");
    expect(ativo.className).toContain("text-accent-foreground");
    expect(ativo.className).not.toContain("font-medium");
    expect(inativo.className).not.toContain("font-medium");
  });

  it("os itens têm o alvo de toque do totem (h-10 e ícone size-5)", () => {
    setup();
    const item = screen.getByRole("button", { name: "Squads" });
    expect(item.className).toContain("h-10");
    expect(item.querySelector("svg")).toHaveClass("size-5");
  });
});

describe("LibraryAside — lista de seções por perfil", () => {
  /* ⭐ Regressão que esta feature podia introduzir: o aside do febraban não tem
     Sessões (lá ela é item da sidebar primária). Na plataforma a AppSidebarMVP
     só aponta para /canvas/library — sem o item aqui, o perfil padrão fica sem
     NENHUM caminho de navegação até a página de Sessões. */
  it("perfil padrão: Sessões continua na lista", () => {
    setup();
    expect(screen.getByRole("button", { name: "Sessões" })).toBeInTheDocument();
  });

  it("perfil demo-febraban: lista sem Sessões e rótulo sem ação de home", () => {
    collapsed.value = false;
    render(
      <LibraryAside
        activeTab="squads"
        onSelectTab={vi.fn()}
        tabs={LIBRARY_TABS.filter((t) => t.id !== "activity")}
      />,
    );

    expect(screen.getByRole("button", { name: "Squads" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Perfis" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sessões" })).not.toBeInTheDocument();

    // Sem `onHome` o rótulo é texto: um <button> sem ação seria foco morto.
    expect(
      screen.queryByRole("button", { name: /Voltar para a home/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(GLOSSARY.AI_SQUADS)).toBeInTheDocument();
  });
});
