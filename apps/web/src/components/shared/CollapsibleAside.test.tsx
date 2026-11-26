/**
 * CollapsibleAside — a casca que a biblioteca do Squads e o Settings agora
 * dividem. O que se pina aqui é o que estava QUEBRADO em uma das duas cópias
 * (2026-09-02): o rótulo desmontava em vez de desbotar, o rail do Settings não
 * tinha tooltip, e o item encolhia de estalo em vez de acompanhar a largura.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Zap } from "lucide-react";

import {
  CollapsibleAside,
  CollapsibleAsideItem,
  CollapsibleAsideSection,
} from "./CollapsibleAside";

const collapsed = vi.hoisted(() => ({ value: false }));
vi.mock("@/layouts/PageSidebarLayout", () => ({
  useSidebarCollapse: () => ({ collapsed: collapsed.value }),
}));

function setup(estaColapsada: boolean, onClick = vi.fn()) {
  collapsed.value = estaColapsada;
  render(
    <CollapsibleAside label="Gerenciamento" width={260}>
      <CollapsibleAsideItem icon={Zap} label="Dashboard" active onClick={onClick} />
      <CollapsibleAsideSection>
        <p>lista de clientes</p>
      </CollapsibleAsideSection>
    </CollapsibleAside>,
  );
  return { onClick };
}

describe("CollapsibleAside", () => {
  it("aberta, a aside se apresenta pelo rótulo do grupo", () => {
    setup(false);
    expect(screen.getByRole("complementary", { name: "Gerenciamento" })).toBeInTheDocument();
    expect(screen.getByText("Gerenciamento")).toBeInTheDocument();
  });

  /* O conteúdo abre na MESMA linha do chevron do PageSidebarLayout (`top-8`):
     rótulo à esquerda, chevron colado na borda direita. Empurrar para baixo
     dele (era `pt-14`) abre uma faixa vazia no topo. */
  it("o conteúdo começa na linha do chevron, não abaixo dele", () => {
    setup(false);
    const conteudo = screen.getByText("Gerenciamento").parentElement!;
    expect(conteudo.className).toContain("pt-8");
  });

  it("colapsada, vira rail de 64px — o mesmo respiro dos dois lados do ícone", () => {
    setup(true);
    const rail = screen.getByRole("complementary", { name: "Painel lateral colapsado" });
    const PAD = 16 + 8; // p-4 do container + px-2 do item
    const ICONE = 16; // size-4
    expect(rail.className).toContain(`w-[${PAD + ICONE + PAD}px]`);
  });

  /* O defeito da LibraryAside: `{!collapsed && <span>}` tirava o rótulo do DOM,
     e ele sumia de estalo enquanto a largura ainda animava. */
  it("colapsada, o rótulo DESBOTA em vez de desmontar", () => {
    setup(true);
    const rotulo = screen.getByText("Dashboard");
    expect(rotulo).toBeInTheDocument();
    expect(rotulo.className).toContain("opacity-0");
    expect(rotulo.className).toContain("transition-opacity");
  });

  /* O `self-start` de antes encolhia o botão de uma vez. O `max-width` faz ele
     acompanhar a curva da aside — e é o que mantém o tooltip ancorado no rail,
     não na borda invisível da largura interna. */
  it("colapsada, o item encolhe para a caixa do ícone na mesma curva da aside", () => {
    setup(true);
    const item = screen.getByRole("button", { name: "Dashboard" });
    expect(item.className).toContain("max-w-8"); // 32px = px-2 + size-4
    expect(item.className).toContain("max-width_500ms");
  });

  /* O defeito do SettingsAside: no rail, o ícone sozinho não diz para onde leva. */
  it("colapsada, o item ganha tooltip com o rótulo", async () => {
    const user = userEvent.setup();
    setup(true);

    await user.hover(screen.getByRole("button", { name: "Dashboard" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Dashboard");
  });

  it("aberta, não há tooltip — o rótulo já está na linha", async () => {
    const user = userEvent.setup();
    setup(false);

    await user.hover(screen.getByRole("button", { name: "Dashboard" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("a seção some do leitor de tela e do ponteiro quando colapsa", () => {
    setup(true);
    const secao = screen.getByText("lista de clientes").parentElement!;
    expect(secao).toHaveAttribute("aria-hidden", "true");
    expect(secao.className).toContain("pointer-events-none");
    expect(secao.className).toContain("opacity-0");
  });

  it("o item ativo se anuncia por aria-current, e o clique chega ao caller", async () => {
    const user = userEvent.setup();
    const { onClick } = setup(false);

    const item = screen.getByRole("button", { name: "Dashboard" });
    expect(item).toHaveAttribute("aria-current", "page");
    // Peso da fonte NÃO entra no destaque: mudaria a largura da linha e
    // deslocaria as vizinhas — no rail, visível.
    expect(item.className).not.toContain("font-medium");

    await user.click(item);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
