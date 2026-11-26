import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { criarLead } from "./leads-api";

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch }));

describe("criarLead", () => {
  beforeEach(() => {
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({ id: "lead-1" });
  });
  afterEach(() => vi.clearAllMocks());

  it("faz POST em /app/leads com o payload serializado e o token", async () => {
    const out = await criarLead(
      { name: "Ana", email: "ana@exemplo.com", sessionId: "sess-1" },
      "token-123",
    );

    expect(out).toEqual({ id: "lead-1" });
    expect(apiFetch).toHaveBeenCalledWith("/app/leads", {
      token: "token-123",
      method: "POST",
      body: JSON.stringify({ name: "Ana", email: "ana@exemplo.com", sessionId: "sess-1" }),
    });
  });

  it("repassa o sourceType quando informado", async () => {
    await criarLead(
      { name: "Ana", email: "ana@exemplo.com", sessionId: "sess-1", sourceType: "ai-squad-session" },
      null,
    );

    const body = JSON.parse((apiFetch.mock.calls[0][1] as { body: string }).body);
    expect(body.sourceType).toBe("ai-squad-session");
  });
});
