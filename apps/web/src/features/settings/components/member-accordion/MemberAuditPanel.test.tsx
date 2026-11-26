import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MemberAuditPanel } from "./MemberAuditPanel";

// O painel lê o log direto do módulo de mocks; controlá-lo é a única forma de
// exercitar cada tipo de evento.
const log = vi.hoisted(() => ({ eventos: [] as Record<string, unknown>[] }));
vi.mock("@/mocks", () => ({
  get MOCK_AUDIT_LOG() {
    return log.eventos;
  },
}));

const ALVO = "u-1";

function evento(over: Record<string, unknown> = {}) {
  return {
    id: `e-${Math.trunc(Number(over.seq ?? 1))}`,
    actor_id: "a-1",
    actor_name: "Bruno Lima",
    target_id: ALVO,
    change_kind: "feature_revoked",
    payload: { feature_key: "run_quali" },
    created_at: "2026-05-11T09:12:00.000Z",
    ...over,
  };
}

function renderPainel() {
  render(<MemberAuditPanel member={{ id: ALVO }} />);
}

beforeEach(() => {
  log.eventos = [];
});

describe("MemberAuditPanel — seleção de eventos", () => {
  it("sem eventos do membro, mostra o vazio", () => {
    log.eventos = [evento({ target_id: "outro" })];
    renderPainel();

    expect(screen.getByText("Nenhum evento registrado.")).toBeInTheDocument();
  });

  it("mostra só os eventos do membro em foco", () => {
    log.eventos = [
      evento({ id: "e-1", actor_name: "Do alvo" }),
      evento({ id: "e-2", target_id: "outro", actor_name: "De outro" }),
    ];
    renderPainel();

    expect(screen.getByText(/Do alvo/)).toBeInTheDocument();
    expect(screen.queryByText(/De outro/)).not.toBeInTheDocument();
  });

  it("limita a cinco eventos, os mais recentes primeiro", () => {
    log.eventos = Array.from({ length: 8 }, (_, i) =>
      evento({
        id: `e-${i}`,
        actor_name: `Ator ${i}`,
        created_at: `2026-05-0${i + 1}T00:00:00.000Z`,
      }),
    );
    renderPainel();

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    // Ordem decrescente por data: o mais novo (Ator 7) entra, o mais velho não.
    expect(screen.getByText(/Ator 7/)).toBeInTheDocument();
    expect(screen.queryByText(/Ator 0/)).not.toBeInTheDocument();
  });
});

describe("MemberAuditPanel — texto por tipo de mudança", () => {
  function frase(over: Record<string, unknown>) {
    log.eventos = [evento(over)];
    renderPainel();
    return screen.getByRole("listitem").textContent ?? "";
  }

  it("traduz a chave da feature para o rótulo em português", () => {
    expect(
      frase({ change_kind: "feature_revoked", payload: { feature_key: "pesquisa_quali" } }),
    ).toContain("revogou acesso a Pesquisa Quali");
  });

  // O audit log é histórico: eventos gravados antes da unificação carregam o
  // nome de então, e o backfill das flags não reescreve auditoria.
  it("evento antigo com a chave 'run_quali' ainda traduz", () => {
    expect(
      frase({ change_kind: "feature_revoked", payload: { feature_key: "run_quali" } }),
    ).toContain("revogou acesso a Pesquisa Quali");
  });

  it("evento antigo com a chave 'generate_personas' ainda traduz", () => {
    expect(
      frase({ change_kind: "feature_granted", payload: { feature_key: "generate_personas" } }),
    ).toContain("concedeu acesso a criação de personas");
  });

  it("feature desconhecida cai na própria chave", () => {
    expect(
      frase({ change_kind: "feature_granted", payload: { feature_key: "feature_nova" } }),
    ).toContain("concedeu acesso a feature_nova");
  });

  it("espaço usa o nome quando existe", () => {
    expect(
      frase({
        change_kind: "workspace_added",
        payload: { workspace_id: "w-1", workspace_name: "Marketing" },
      }),
    ).toContain('adicionou ao espaço "Marketing"');
  });

  it("espaço cai no id quando não há nome", () => {
    expect(
      frase({ change_kind: "workspace_removed", payload: { workspace_id: "w-9" } }),
    ).toContain('removeu do espaço "w-9"');
  });

  it("promoção e rebaixamento têm verbos distintos", () => {
    expect(frase({ change_kind: "role_promoted", payload: { new_role: "admin" } })).toContain(
      "promoveu para admin",
    );
  });

  it("rebaixamento é descrito como alteração, não como rebaixamento", () => {
    // A copy evita a palavra "rebaixou" de propósito.
    expect(frase({ change_kind: "role_demoted", payload: { new_role: "member" } })).toContain(
      "alterou role para member",
    );
  });

  it("cliente atribuído usa o nome quando existe", () => {
    expect(
      frase({ change_kind: "tenant_assigned", payload: { tenant_id: "t-1", tenant_name: "Itaú" } }),
    ).toContain('atribuiu o cliente "Itaú"');
  });

  it("cliente removido cai no id sem nome", () => {
    expect(frase({ change_kind: "tenant_unassigned", payload: { tenant_id: "t-9" } })).toContain(
      'removeu o cliente "t-9"',
    );
  });

  it("permissão de publicar distingue ativar de desativar", () => {
    expect(
      frase({ change_kind: "can_publish_toggled", payload: { new_value: true } }),
    ).toContain("ativou permissão de publicar");
  });

  it("desativar publicação usa o verbo negativo", () => {
    expect(
      frase({ change_kind: "can_publish_toggled", payload: { new_value: false } }),
    ).toContain("desativou permissão de publicar");
  });

  it("tipo desconhecido cai num texto genérico", () => {
    expect(frase({ change_kind: "tipo_inventado", payload: {} })).toContain("alterou permissões");
  });
});

describe("MemberAuditPanel — carimbo de tempo", () => {
  const haMinutos = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  function carimbo(created_at: string) {
    log.eventos = [evento({ created_at })];
    renderPainel();
    const item = screen.getByRole("listitem");
    return item.querySelector("span:last-child")?.textContent ?? "";
  }

  it("menos de um minuto é 'agora'", () => {
    expect(carimbo(haMinutos(0))).toBe("agora");
  });

  it("dentro da hora conta minutos", () => {
    expect(carimbo(haMinutos(20))).toBe("há 20min");
  });

  it("dentro do dia conta horas", () => {
    expect(carimbo(haMinutos(3 * 60))).toBe("há 3h");
  });

  it("dentro da semana conta dias", () => {
    expect(carimbo(haMinutos(2 * 24 * 60))).toBe("há 2d");
  });

  it("acima de uma semana vira data absoluta", () => {
    expect(carimbo("2026-01-15T09:00:00.000Z")).toBe("15 de jan. de 2026");
  });
});
