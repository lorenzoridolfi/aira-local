/**
 * Rede do selo de autoria no header do grupo (modo editable, mjv-admin).
 *
 * O selo é um ícone: sozinho ele não diz nada a quem usa leitor de tela. O
 * texto "Editável pelo administrador MJV" precisa continuar chegando à árvore
 * de acessibilidade — antes via `role="img"` + `aria-label` no wrapper, agora
 * via ícone `aria-hidden` + texto `sr-only`. O que se fixa aqui é o recado,
 * não o mecanismo: ele existe no modo editable e não existe no modo tenant.
 */

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { SourceProjectGroup, type LockedSource } from "./SourceProjectGroup";

const items: LockedSource[] = [
  { id: "1", title: "Manual da marca.pdf", type: "pdf", size: "1,2 MB" },
];

describe("SourceProjectGroup — selo de autoria", () => {
  it("anuncia 'Editável pelo administrador MJV' no modo editable", () => {
    render(<SourceProjectGroup title="MJV" items={items} editable />);

    expect(
      screen.getByText("Editável pelo administrador MJV"),
    ).toBeInTheDocument();
  });

  it("não anuncia nada disso no modo tenant (somente consulta)", () => {
    render(<SourceProjectGroup title="MJV" items={items} />);

    expect(
      screen.queryByText("Editável pelo administrador MJV"),
    ).toBeNull();
    expect(screen.getByText(/somente consulta/)).toBeInTheDocument();
  });
});
