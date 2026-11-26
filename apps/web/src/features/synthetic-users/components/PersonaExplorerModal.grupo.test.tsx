import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PersonaExplorerModal } from "./PersonaExplorerModal";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";

vi.mock("@/lib/tags-store", () => ({
  getKnownTags: vi.fn(() => []),
  addKnownTag: vi.fn((t: string) => t.trim()),
}));

const cluster: PersonaGroup = {
  id: "g1",
  label: "Ouvintes Mundo Livre",
  description: "Ouvintes de rádio em Curitiba.",
  tipo: "b2c",
  sample_count: 1,
};

const persona = {
  id: "p1",
  nome: "Ricardo Mello",
  sexo: "Masculino",
  idade: 42,
  profissao: "Advogado",
  cidade: "São Paulo",
  resumo: "Sócio de escritório que delega a vida pessoal.",
} as unknown as PersonaProfile;

function montar(over: Partial<Parameters<typeof PersonaExplorerModal>[0]> = {}) {
  render(
    <PersonaExplorerModal
      open
      onOpenChange={vi.fn()}
      cluster={cluster}
      users={[persona]}
      {...over}
    />,
  );
}

describe("PersonaExplorerModal · abre no grupo", () => {
  it("a primeira vista é o grupo, com o perfil do briefing", () => {
    montar({ onUpdateGroup: vi.fn() });

    // O título do diálogo (sr-only) também é um heading com o nome do grupo.
    const vista = document.querySelector("[data-persona-group]") as HTMLElement;
    expect(within(vista).getByRole("heading", { name: "Ouvintes Mundo Livre" })).toBeInTheDocument();
    expect(within(vista).getByRole("button", { name: "Perfil das personas B2C" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Grupo Ouvintes Mundo Livre" })).toHaveAttribute("aria-current", "true");
  });

  it("na vista do grupo, com a sidebar aberta, a lista de personas aparece", async () => {
    const user = userEvent.setup();
    montar();

    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(document.querySelector("[data-persona-group]")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ricardo Mello" })).toBeInTheDocument();
  });

  it("na vista do grupo a sidebar recolhida mostra só o grupo; aberta uma persona, a lista volta", async () => {
    const user = userEvent.setup();
    montar();

    expect(screen.queryByRole("button", { name: "Ricardo Mello" })).not.toBeInTheDocument();

    const vista = document.querySelector("[data-persona-group]") as HTMLElement;
    await user.click(within(vista).getByText("Ricardo Mello"));
    expect(screen.getByText("Sócio de escritório que delega a vida pessoal.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ricardo Mello" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Grupo Ouvintes Mundo Livre" }));
    expect(document.querySelector("[data-persona-group]")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ricardo Mello" })).not.toBeInTheDocument();
  });

  it("a vista do grupo tem Excluir grupo e Baixar grupo, ligados a quem chama", async () => {
    const user = userEvent.setup();
    const onDeleteGroup = vi.fn();
    const onDownloadGroup = vi.fn();
    montar({ onDeleteGroup, onDownloadGroup });

    await user.click(screen.getByRole("button", { name: "Excluir grupo" }));
    await user.click(screen.getByRole("button", { name: "Baixar grupo" }));
    expect(onDeleteGroup).toHaveBeenCalledTimes(1);
    expect(onDownloadGroup).toHaveBeenCalledTimes(1);
  });

  it("em modo leitura (sem canDownload), a vista do grupo não mostra Baixar grupo", () => {
    montar({ onDownloadGroup: vi.fn(), canDownload: false });
    expect(screen.queryByRole("button", { name: "Baixar grupo" })).not.toBeInTheDocument();
  });

  it("sem os handlers, a vista do grupo não mostra excluir nem baixar", () => {
    montar();
    expect(screen.queryByRole("button", { name: "Excluir grupo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Baixar grupo" })).not.toBeInTheDocument();
  });

  it("o card da persona na vista do grupo abre o perfil dela, como a sidebar", async () => {
    const user = userEvent.setup();
    montar();

    const vista = document.querySelector("[data-persona-group]") as HTMLElement;
    await user.click(within(vista).getByText("Ricardo Mello"));
    expect(screen.getByText("Sócio de escritório que delega a vida pessoal.")).toBeInTheDocument();
    expect(document.querySelector("[data-persona-group]")).not.toBeInTheDocument();
  });

  it("com persona pedida na abertura, abre nela", () => {
    montar({ initialUserId: "p1" });

    expect(screen.getByText("Sócio de escritório que delega a vida pessoal.")).toBeInTheDocument();
  });
});
