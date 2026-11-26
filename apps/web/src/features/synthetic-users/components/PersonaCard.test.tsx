import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PersonaCard } from "./PersonaCard";
import type { PersonaGroup } from "@/features/synthetic-users/types";

const store = vi.hoisted(() => ({
  getKnownTags: vi.fn(),
  addKnownTag: vi.fn(),
}));
vi.mock("@/lib/tags-store", () => store);

const base: PersonaGroup = {
  id: "g1",
  label: "Donos de veículos",
  description: "",
  persona_ids: [],
  sample_count: 4,
  generated_at: "2026-04-23T10:00:00.000Z",
  created_at: "2026-04-23T10:00:00.000Z",
  attributes: [],
};

function montar(cluster: PersonaGroup, over: Partial<Parameters<typeof PersonaCard>[0]> = {}) {
  const onChangeTags = vi.fn();
  render(
    <PersonaCard
      cluster={cluster}
      isSelected={false}
      onClick={vi.fn()}
      onToggleSelection={vi.fn()}
      onDelete={vi.fn()}
      onChangeTags={onChangeTags}
      {...over}
    />,
  );
  return { onChangeTags };
}

async function abrirSubmenu(user: ReturnType<typeof userEvent.setup>, rotulo: RegExp) {
  await user.click(screen.getByRole("button", { name: "Mais opções" }));
  await user.click(screen.getByRole("menuitem", { name: rotulo }));
}

beforeEach(() => {
  store.getKnownTags.mockReset().mockReturnValue(["Piloto"]);
  store.addKnownTag.mockReset().mockImplementation((t: string) => t.trim());
});

describe("PersonaCard · tag do grupo já criado", () => {
  it("sem tag, o menu oferece adicionar e grava a tag escolhida", async () => {
    const user = userEvent.setup();
    const { onChangeTags } = montar(base);

    await abrirSubmenu(user, /Adicionar tag/);
    // Clique sem mover o ponteiro: no jsdom o movimento fecha o submenu.
    fireEvent.click(await screen.findByRole("menuitem", { name: "Piloto" }));

    expect(onChangeTags).toHaveBeenCalledWith(base, ["Piloto"]);
  });

  it("sugere as tags dos outros grupos, que o catálogo local não conhece", async () => {
    const user = userEvent.setup();
    montar(base, { knownTags: ["Cliente Alelo"] });

    await abrirSubmenu(user, /Adicionar tag/);

    expect(await screen.findByRole("menuitem", { name: "Cliente Alelo" })).toBeInTheDocument();
  });

  it("com tag, o menu oferece trocar e remover", async () => {
    const user = userEvent.setup();
    const comTag = { ...base, tags: ["B2B"] };
    const { onChangeTags } = montar(comTag);

    await abrirSubmenu(user, /Trocar tag/);
    fireEvent.click(await screen.findByRole("menuitem", { name: /Remover tag/ }));

    expect(onChangeTags).toHaveBeenCalledWith(comTag, []);
  });

  it("sem handler de tag, o item não aparece", async () => {
    const user = userEvent.setup();
    montar(base, { onChangeTags: undefined });

    await user.click(screen.getByRole("button", { name: "Mais opções" }));

    expect(screen.queryByRole("menuitem", { name: /Adicionar tag/ })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Apagar/ })).toBeInTheDocument();
  });
});

describe("PersonaCard · público do grupo", () => {
  it("mostra o tipo antes da contagem, separados por um ponto", () => {
    montar({ ...base, tipo: "b2b" });
    const rodape = screen.getByText(/B2B/);
    expect(rodape).toHaveTextContent("B2B·4");
  });

  it("sem tipo, só a contagem", () => {
    montar(base);
    expect(screen.queryByText(/B2B|B2C/)).not.toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });
});

describe("PersonaCard · relatório de LLM", () => {
  it("sem o handler, o item não aparece no menu", async () => {
    const user = userEvent.setup();
    montar(base);
    await user.click(screen.getByRole("button", { name: "Mais opções" }));
    expect(screen.queryByRole("menuitem", { name: /Exportar relatório de LLM/ })).not.toBeInTheDocument();
  });

  it("com o handler, o item aparece e chama com o grupo", async () => {
    const user = userEvent.setup();
    const onExportLlmReport = vi.fn();
    montar(base, { onExportLlmReport });
    await user.click(screen.getByRole("button", { name: "Mais opções" }));
    await user.click(screen.getByRole("menuitem", { name: /Exportar relatório de LLM/ }));
    expect(onExportLlmReport).toHaveBeenCalledWith(base);
  });

  it("só com o handler, o menu ⋮ já aparece", () => {
    montar(base, { onDelete: undefined, onChangeTags: undefined, onExportLlmReport: vi.fn() });
    expect(screen.getByRole("button", { name: "Mais opções" })).toBeInTheDocument();
  });
});
