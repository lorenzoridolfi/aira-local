import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { InvoicesList } from "@/features/settings/components/billing/InvoicesList";
import { ComportamentaisBlock } from "@/features/research/components/blocks/ComportamentaisBlock";
import { ContextuaisBlock } from "@/features/research/components/blocks/ContextuaisBlock";

// Smoke test da adoção do DS <Empty> (F4/F11). Renderiza só o branch vazio —
// dobra como compile-check do uso de COPY.empty (vite build pula o tsc).
describe("Empty states via DS Empty", () => {
  it("InvoicesList sem faturas mostra o Empty", () => {
    render(<InvoicesList invoices={[]} />);
    expect(screen.getByText("Nenhuma fatura")).toBeInTheDocument();
  });

  it("ComportamentaisBlock sem chips mostra o Empty", () => {
    render(<ComportamentaisBlock chips={[]} total={0} />);
    expect(screen.getByText("Nenhum atributo comportamental")).toBeInTheDocument();
  });

  it("ContextuaisBlock sem chips mostra o Empty", () => {
    render(<ContextuaisBlock chips={[]} total={0} />);
    expect(screen.getByText("Nenhum atributo contextual")).toBeInTheDocument();
  });
});
