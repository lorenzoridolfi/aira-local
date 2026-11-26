import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Expert, ExpertSquad } from "../types";
import { SquadCard } from "./SquadCard";

/* Os nomes dos clientes do rodapé vêm do `useTenants`, que exige o TenantsProvider. */
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({
    tenants: ["Bradesco", "Itaú", "Vibra", "Claro", "Nubank"].map((name, i) => ({
      id: `t${i + 1}`,
      name,
    })),
  }),
}));

const experts: Expert[] = [
  { id: "e1", name: "Ana", role: "Analista", description: "", skills: [] } as unknown as Expert,
];

const squad: ExpertSquad = {
  id: "squad-x",
  name: "Squad X",
  mission: "Uma missão",
  status: "live",
  category: "innovation",
  leadId: "e1",
  leadTitle: "Lead",
  members: [{ expertId: "e1", skillIds: [] }],
  knowledgeIds: [],
  keywords: [],
} as unknown as ExpertSquad;

describe("SquadCard: o selo da audiência", () => {
  /* Com `audience` (a MJV) o rodapé são os clientes em chips, no lugar de "n
     membros" e do selo (23/09): até três, e acima disso três mais "+n". */
  it("com `audience`, o rodapé nomeia os clientes, até três e depois +n", () => {
    const { unmount } = render(
      <SquadCard squad={squad} experts={experts} audience={{ tenantIds: ["t1", "t2"], allClients: false }} />,
    );
    expect(screen.getByText("Bradesco")).toBeInTheDocument();
    expect(screen.getByText("Itaú")).toBeInTheDocument();
    expect(screen.queryByText(/membros/)).toBeNull();
    expect(screen.queryByText("2 clientes")).toBeNull();
    unmount();

    render(
      <SquadCard
        squad={squad}
        experts={experts}
        audience={{ tenantIds: ["t1", "t2", "t3", "t4", "t5"], allClients: false }}
      />,
    );
    expect(screen.getByText("Vibra")).toBeInTheDocument();
    expect(screen.queryByText("Claro")).toBeNull();
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  /* Uso na tela (01/11): um nome longo (ou o id de um cliente fora da lista) não truncava, saía
     do card e passava por cima da contagem de sessões. */
  it("nome longo de cliente trunca no chip e fica inteiro no title", () => {
    const longo = "4f5cf797-3e25-418c-8a7e-cd8a0c0a0a2a";
    render(
      <SquadCard
        squad={squad}
        experts={experts}
        audience={{ tenantIds: [longo], allClients: false }}
        sessions={{ count: 1 } as never}
      />,
    );
    const nome = screen.getByText(longo);
    expect(nome.className).toMatch(/truncate/);
    const chip = nome.closest("[data-slot='chip']") as HTMLElement;
    expect(chip.className).toMatch(/max-w-full/);
    expect(chip.getAttribute("title")).toBe(longo);
  });

  it("sem cliente diz Sem associação; a todos, nada", () => {
    const { unmount } = render(
      <SquadCard squad={squad} experts={experts} audience={{ tenantIds: [], allClients: false }} />,
    );
    expect(screen.getByText("Sem associação")).toBeInTheDocument();
    expect(screen.queryByText("Interno")).toBeNull();
    unmount();

    render(
      <SquadCard
        squad={squad}
        experts={experts}
        sessions={{ count: 0 }}
        audience={{ tenantIds: [], allClients: true }}
      />,
    );
    // Sem selo: nem chip, nem o globo, que no processo quer dizer busca na web.
    expect(screen.queryByRole("img", { name: "Todos os clientes" })).toBeNull();
    expect(screen.queryByText("Todos os clientes")).toBeNull();
    expect(screen.getByText("0 sessões")).toBeInTheDocument();
  });

  it("na variante deitada também", () => {
    render(
      <SquadCard
        squad={squad}
        experts={experts}
        variant="row"
        audience={{ tenantIds: [], allClients: true }}
      />,
    );
    expect(screen.getByText("Geral")).toBeInTheDocument();
  });

  it("sem `audience` (o cliente) não há selo nenhum, e o rodapé segue com os membros", () => {
    render(<SquadCard squad={squad} experts={experts} />);
    expect(screen.getByText("1 membros")).toBeInTheDocument();
    for (const rotulo of ["Geral", "Interno", /cliente/]) {
      expect(screen.queryByText(rotulo)).toBeNull();
    }
  });
});
