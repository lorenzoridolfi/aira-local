import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TenantSummaryHeader } from "./TenantSummaryHeader";
import type { TenantOverview } from "@/features/admin/types/tenant-overview";

/* Texto de renovação: 4 ramos encadeados (sem data → nada; vencida; amanhã;
   N dias). A ordem importa — `days <= 0` vence `days === 1`. */

const DIA_MS = 86_400_000;
const emDias = (n: number) => new Date(Date.now() + n * DIA_MS + 60_000).toISOString();

function overview(next_renewal_at: string | null): TenantOverview {
  return {
    status: "ativo",
    plan_id: "p",
    members_used: 1,
    seats_limit: 10,
    workspaces_used: 1,
    workspaces_limit: 5,
    ai_tokens_consumed: 0,
    ai_tokens_limit: 100,
    storage_used_gb: 0,
    storage_limit_gb: 10,
    personas_this_month: 0,
    interviews_this_month: 0,
    next_renewal_at,
    pending_invites: 0,
    active_jobs: 0,
  };
}

describe("TenantSummaryHeader — texto de renovação", () => {
  it("sem data de renovação, não mostra nada sobre renovar", () => {
    const { container } = render(<TenantSummaryHeader overview={overview(null)} />);

    expect(container.textContent).not.toMatch(/Renova/);
  });

  it("data no passado vira 'venceu' (e não 'renova em N dias')", () => {
    render(<TenantSummaryHeader overview={overview(emDias(-5))} />);

    expect(screen.getByText(/Renovação venceu em/)).toBeInTheDocument();
  });

  it("faltando 1 dia, mostra 'Renova amanhã'", () => {
    render(<TenantSummaryHeader overview={overview(emDias(0))} />);

    expect(screen.getByText("Renova amanhã")).toBeInTheDocument();
  });

  it("faltando mais de 1 dia, mostra a contagem em dias", () => {
    render(<TenantSummaryHeader overview={overview(emDias(6))} />);

    expect(screen.getByText("Renova em 7 dias")).toBeInTheDocument();
  });
});
