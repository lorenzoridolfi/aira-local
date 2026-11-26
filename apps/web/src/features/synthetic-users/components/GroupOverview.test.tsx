import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GroupOverview } from "./GroupOverview";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";

vi.mock("@/lib/tags-store", () => ({
  getKnownTags: vi.fn(() => []),
  addKnownTag: vi.fn((t: string) => t.trim()),
}));

const cluster: PersonaGroup = {
  id: "g1",
  label: "Ouvintes Mundo Livre",
  description: "Ouvintes de rádio de 25 a 45 anos em Curitiba.",
  tipo: "b2c",
  tags: ["Mundo Livre"],
  sample_count: 10,
  briefing: { contexto: "Rádio FM com foco em rock e humor." },
  attributes: [
    { id: "idade", label: "Faixa etária", value: "25-35, 36-45", type: "list", category: "demographic", source: "schema" },
    { id: "habito", label: "Hábito de consumo", value: "Rádio no carro", type: "freetext", category: "behavioral", source: "ai" },
  ],
};

const personas = [
  { id: "p1", nome: "Ana Souza", idade: 34, sexo: "Feminino", classe: "B1", profissao: "Arquiteta" },
  { id: "p2", nome: "Bruno Lima", idade: 41, sexo: "Masculino", classe: "C1", profissao: "Motorista" },
] as PersonaProfile[];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GroupOverview · o grupo como foi criado", () => {
  it("mostra nome, público, contagem, tag, perfil e contexto do briefing", async () => {
    const user = userEvent.setup();
    render(<GroupOverview cluster={cluster} personaCount={10} onUpdate={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "Ouvintes Mundo Livre" })).toBeInTheDocument();
    expect(screen.getByText(/10 personas/)).toHaveTextContent("B2C·10 personas");
    expect(screen.getByText("Mundo Livre")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Perfil das personas B2C" }));
    await user.click(screen.getByRole("button", { name: "Contexto do produto ou serviço" }));
    expect(screen.getByText("Ouvintes de rádio de 25 a 45 anos em Curitiba.")).toBeInTheDocument();
    expect(screen.getByText("Rádio FM com foco em rock e humor.")).toBeInTheDocument();
  });

  it("põe o briefing em dois acordeões fechados, com o público no título do perfil", async () => {
    const user = userEvent.setup();
    render(<GroupOverview cluster={cluster} personaCount={10} />);

    expect(screen.getByText("Briefing")).toBeInTheDocument();
    const perfil = screen.getByRole("button", { name: "Perfil das personas B2C" });
    expect(perfil).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Contexto do produto ou serviço" })).toHaveAttribute("aria-expanded", "false");

    await user.click(perfil);
    expect(screen.getByText("Ouvintes de rádio de 25 a 45 anos em Curitiba.")).toBeInTheDocument();
  });

  it("sem contexto do produto, o acordeão dele não aparece", () => {
    render(<GroupOverview cluster={{ ...cluster, briefing: undefined, tipo: undefined }} personaCount={10} />);

    expect(screen.getByRole("button", { name: "Perfil das personas" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Contexto do produto ou serviço" })).not.toBeInTheDocument();
  });

  it("mostra um card por persona, sem checkbox, e o clique abre o perfil", async () => {
    const user = userEvent.setup();
    const onOpenPersona = vi.fn();
    render(<GroupOverview cluster={cluster} personaCount={2} personas={personas} onOpenPersona={onOpenPersona} />);

    expect(screen.getByText("Personas")).toBeInTheDocument();
    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    await user.click(screen.getByText("Ana Souza"));
    expect(onOpenPersona).toHaveBeenCalledWith("p1");
  });

  it("sem personas carregadas, a seção de cards não aparece", () => {
    render(<GroupOverview cluster={cluster} personaCount={10} />);
    expect(screen.queryByText("Personas")).not.toBeInTheDocument();
  });

  it("agrupa os atributos em um acordeão por categoria", async () => {
    const user = userEvent.setup();
    render(<GroupOverview cluster={cluster} personaCount={10} />);

    const demograficos = screen.getByRole("button", { name: /Demográficos/ });
    expect(screen.getByRole("button", { name: /Comportamentais/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Profissional/ })).not.toBeInTheDocument();

    await user.click(demograficos);
    expect(screen.getByText("Faixa etária")).toBeInTheDocument();
    expect(screen.getByText("25-35")).toBeInTheDocument();
    expect(screen.getByText("36-45")).toBeInTheDocument();
  });

  it("edita o nome e grava só o nome", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<GroupOverview cluster={cluster} personaCount={10} onUpdate={onUpdate} />);

    await user.click(screen.getByRole("button", { name: "Editar nome" }));
    const campo = screen.getByRole("textbox", { name: "Nome do grupo" });
    await user.clear(campo);
    await user.type(campo, "Ouvintes da manhã");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onUpdate).toHaveBeenCalledWith({ label: "Ouvintes da manhã" });
  });

  it("nome vazio não grava e diz o que falta", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<GroupOverview cluster={cluster} personaCount={10} onUpdate={onUpdate} />);

    await user.click(screen.getByRole("button", { name: "Editar nome" }));
    await user.clear(screen.getByRole("textbox", { name: "Nome do grupo" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("Preencha o nome do grupo.")).toBeInTheDocument();
  });

  it("se a gravação falha, o nome continua em edição", async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn().mockRejectedValue(new Error("500"));
    render(<GroupOverview cluster={cluster} personaCount={10} onUpdate={onUpdate} />);

    await user.click(screen.getByRole("button", { name: "Editar nome" }));
    await user.type(screen.getByRole("textbox", { name: "Nome do grupo" }), " 2");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("textbox", { name: "Nome do grupo" })).toBeInTheDocument();
  });

  it("sem handler, nome e tag ficam só de leitura", () => {
    render(<GroupOverview cluster={cluster} personaCount={10} />);

    expect(screen.queryByRole("button", { name: "Editar nome" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Trocar tag/ })).not.toBeInTheDocument();
  });
});
