import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LibraryOverview } from "./LibraryOverview";
import { GLOSSARY } from "@/lib/ui/glossary";

function setup() {
  const onSquads = vi.fn();
  const onProfiles = vi.fn();
  const onSessions = vi.fn();
  render(
    <LibraryOverview
      onSquads={onSquads}
      onProfiles={onProfiles}
      onSessions={onSessions}
    />,
  );
  return { onSquads, onProfiles, onSessions };
}

describe("LibraryOverview — home da biblioteca", () => {
  it("apresenta a biblioteca com o termo do glossário", () => {
    setup();
    expect(
      screen.getByRole("heading", { name: GLOSSARY.AI_SQUADS }),
    ).toBeInTheDocument();
  });

  it("mostra os três caminhos do catálogo", () => {
    setup();
    expect(screen.getByRole("button", { name: /Squads/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Perfis/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sessões/ })).toBeInTheDocument();
  });

  it("cada card chama o próprio callback, e só ele", async () => {
    const user = userEvent.setup();
    const { onSquads, onProfiles, onSessions } = setup();

    await user.click(screen.getByRole("button", { name: /Squads/ }));
    expect(onSquads).toHaveBeenCalledTimes(1);
    expect(onProfiles).not.toHaveBeenCalled();
    expect(onSessions).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /Perfis/ }));
    expect(onProfiles).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: /Sessões/ }));
    expect(onSessions).toHaveBeenCalledTimes(1);
  });

  it("renderiza a ilustração como decorativa (fora da árvore de acessibilidade)", () => {
    const { container } = render(
      <LibraryOverview onSquads={vi.fn()} onProfiles={vi.fn()} onSessions={vi.fn()} />,
    );
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute("alt", "");
  });
});
