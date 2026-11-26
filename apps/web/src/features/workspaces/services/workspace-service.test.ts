import { describe, it, expect, vi, beforeEach } from "vitest";
import { workspaceService } from "./workspace-service";
import { artifactService } from "./artifact-service";

vi.mock("@/lib/id", () => ({ generateId: () => "id-fixo" }));

const CHAVE = "aira_workspaces";

const entrada = (over: Record<string, unknown> = {}) =>
  ({ name: "Espaço", challenge: "Desafio", icon: "Box", ...over }) as never;

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

/** Lê o armazenamento cru, para verificar o que foi realmente persistido. */
const persistido = () => JSON.parse(localStorage.getItem(CHAVE) ?? "[]");

describe("workspaceService — criação", () => {
  it("persiste com id gerado e carimbos de tempo", async () => {
    const ws = await workspaceService.createWorkspace(entrada());

    expect(ws.id).toBe("id-fixo");
    expect(ws.created_at).toBe(ws.updated_at);
    expect(persistido()).toHaveLength(1);
  });

  it("cor ausente recebe o valor de reserva", async () => {
    const ws = await workspaceService.createWorkspace(entrada({ color: undefined }));
    expect(ws.color).toBe("#6366f1");
  });

  it("cor informada é respeitada", async () => {
    const ws = await workspaceService.createWorkspace(entrada({ color: "#ff0000" }));
    expect(ws.color).toBe("#ff0000");
  });

  it("sem artefatos, o status de RAG nasce vazio", async () => {
    const ws = await workspaceService.createWorkspace(entrada());
    expect(ws.rag_status).toBe("empty");
    expect(ws.artifact_ids).toEqual([]);
  });

  it("com artefatos, o status já nasce preenchido", async () => {
    const ws = await workspaceService.createWorkspace(entrada({ artifact_ids: ["a-1"] }));
    expect(ws.rag_status).toBe("has_artifacts");
  });

  it("lista de artefatos vazia conta como vazio", async () => {
    const ws = await workspaceService.createWorkspace(entrada({ artifact_ids: [] }));
    expect(ws.rag_status).toBe("empty");
  });
});

describe("workspaceService — leitura", () => {
  it("recupera o espaço persistido", async () => {
    await workspaceService.createWorkspace(entrada({ name: "Pesquisa" }));

    const ws = await workspaceService.getWorkspace("id-fixo");

    expect(ws.name).toBe("Pesquisa");
  });

  it("id inexistente rejeita nomeando o id", async () => {
    await expect(workspaceService.getWorkspace("nao-existe")).rejects.toThrow(
      "Workspace nao-existe não encontrado",
    );
  });

  it("armazenamento vazio devolve nada, sem quebrar", async () => {
    await expect(workspaceService.getWorkspace("x")).rejects.toThrow();
  });

  it("armazenamento corrompido é tratado como vazio", async () => {
    // JSON inválido não pode derrubar a aplicação inteira no boot.
    localStorage.setItem(CHAVE, "{isto não é json");

    await expect(workspaceService.getWorkspace("x")).rejects.toThrow("não encontrado");
  });
});

describe("workspaceService — atualização", () => {
  async function criar() {
    return workspaceService.createWorkspace(entrada({ name: "Antigo", color: "#111111" }));
  }

  it("altera só os campos informados", async () => {
    await criar();

    const ws = await workspaceService.updateWorkspace("id-fixo", { name: "Novo" } as never);

    expect(ws.name).toBe("Novo");
    // O que não veio no patch permanece.
    expect(ws.color).toBe("#111111");
  });

  it("campo ausente do patch NÃO é apagado", async () => {
    await criar();

    const ws = await workspaceService.updateWorkspace("id-fixo", {} as never);

    expect(ws.name).toBe("Antigo");
  });

  it("string vazia é uma alteração válida, não um 'não informado'", async () => {
    await criar();

    const ws = await workspaceService.updateWorkspace("id-fixo", { name: "" } as never);

    // A guarda é `!== undefined`, então limpar o campo funciona.
    expect(ws.name).toBe("");
  });

  it("trocar a lista de artefatos recalcula o status de RAG", async () => {
    await criar();

    const comArtefatos = await workspaceService.updateWorkspace("id-fixo", {
      artifact_ids: ["a-1", "a-2"],
    } as never);
    expect(comArtefatos.rag_status).toBe("has_artifacts");

    const semArtefatos = await workspaceService.updateWorkspace("id-fixo", {
      artifact_ids: [],
    } as never);
    expect(semArtefatos.rag_status).toBe("empty");
  });

  it("atualiza o carimbo de modificação", async () => {
    const criado = await criar();
    vi.setSystemTime(new Date(Date.parse(criado.created_at) + 60_000));

    const ws = await workspaceService.updateWorkspace("id-fixo", { name: "X" } as never);

    expect(ws.updated_at).not.toBe(criado.created_at);
    vi.useRealTimers();
  });

  it("id inexistente rejeita", async () => {
    await expect(
      workspaceService.updateWorkspace("nao-existe", { name: "X" } as never),
    ).rejects.toThrow("não encontrado");
  });

  it("a alteração sobrevive à releitura", async () => {
    await criar();
    await workspaceService.updateWorkspace("id-fixo", { name: "Persistido" } as never);

    const relido = await workspaceService.getWorkspace("id-fixo");

    expect(relido.name).toBe("Persistido");
  });
});

describe("workspaceService — exclusão", () => {
  it("remove do armazenamento", async () => {
    await workspaceService.createWorkspace(entrada());

    await workspaceService.deleteWorkspace("id-fixo");

    expect(persistido()).toHaveLength(0);
  });

  it("excluir id inexistente é silencioso", async () => {
    await expect(workspaceService.deleteWorkspace("nao-existe")).resolves.toBeUndefined();
  });
});

describe("workspaceService — espaço com artefatos", () => {
  it("devolve só os artefatos referenciados pelo espaço", async () => {
    vi.spyOn(artifactService, "getAvailableArtifacts").mockReturnValue([
      { id: "a-1" },
      { id: "a-2" },
      { id: "a-3" },
    ] as never);
    await workspaceService.createWorkspace(entrada({ artifact_ids: ["a-1", "a-3"] }));

    const { workspace, artifacts } = await workspaceService.getWorkspaceWithArtifacts("id-fixo");

    expect(workspace.id).toBe("id-fixo");
    expect(artifacts.map((a) => a.id)).toEqual(["a-1", "a-3"]);
  });

  it("referência a artefato que não existe mais é ignorada", async () => {
    vi.spyOn(artifactService, "getAvailableArtifacts").mockReturnValue([{ id: "a-1" }] as never);
    await workspaceService.createWorkspace(entrada({ artifact_ids: ["a-1", "sumiu"] }));

    const { artifacts } = await workspaceService.getWorkspaceWithArtifacts("id-fixo");

    expect(artifacts.map((a) => a.id)).toEqual(["a-1"]);
  });

  it("espaço inexistente propaga a rejeição", async () => {
    await expect(workspaceService.getWorkspaceWithArtifacts("nao-existe")).rejects.toThrow(
      "não encontrado",
    );
  });
});
