// Rede de caracterização do CreateWorkspaceModal.
//
// O componente é um formulário de DOIS passos cujo markup depende de cinco
// decisões independentes — e são elas (não o layout) que geram a complexidade:
//   1. modo criar × modo editar (`workspace` presente)  → título, ação, passo 2
//   2. quem pode escolher o tipo do espaço (`canPickKind` = mjv-admin, ou
//      mjv-member dentro de um cliente) e qual é o `defaultKind`
//   3. kind `standard` × variantes MJV → "(opcional)" inline × tooltip, e a
//      seção de ícone/cor só existe em `standard`
//   4. seções colapsáveis (Contexto e Ícone e cor) → chevron + conteúdo
//   5. arrastar/soltar × input de arquivo → overlay, lista de fontes e remoção
//
// Cada teste abaixo fixa um desses ramos observando o DOM e as chamadas de
// `onCreate`/`onUpdate`/`navigate`, de modo que a extração de sub-renders não
// possa mudar o comportamento sem quebrar o teste.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { COPY } from "@/lib/ui/copy";
import { MOCK_RESULTADOS, MOCK_USERS } from "@/mocks";
import type { Artifact, CreateWorkspaceInput, Workspace } from "../types";

/* ── Estado mutável compartilhado com os mocks ───────────────────────── */

const h = vi.hoisted(() => ({
  isMobile: false,
  isMJV: false,
  isMjvAdmin: false,
  currentTenantId: null as string | null,
  navigate: vi.fn(),
}));

vi.mock("react-router", () => ({ useNavigate: () => h.navigate }));
vi.mock("@aira/ui/components/use-mobile", () => ({ useIsMobile: () => h.isMobile }));
vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => h.isMJV,
  useIsMjvAdmin: () => h.isMjvAdmin,
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: h.currentTenantId }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { toast } from "sonner";
import { CreateWorkspaceModal } from "./CreateWorkspaceModal";
import { WORKSPACE_ICON_NAMES } from "./workspace-icons";

/* ── Fixtures ────────────────────────────────────────────────────────── */

const CREATED: Workspace = {
  id: "ws-novo",
  name: "Espaço novo",
  color: "#6366f1",
  rag_status: "empty",
  artifact_ids: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const EXISTING: Workspace = {
  id: "ws-1",
  name: "Espaço salvo",
  kind: "standard",
  icon: "Rocket",
  color: "#22c55e",
  custom_instructions: "Instruções salvas",
  rag_status: "has_artifacts",
  artifact_ids: ["a1", "a2"],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const ARTIFACTS: Artifact[] = [
  { id: "a1", type: "persona", name: "Persona A", summary: "12 KB", data: MOCK_USERS[0] },
  { id: "a2", type: "interview", name: "Entrevista B", summary: "34 KB", data: MOCK_RESULTADOS },
];

type SetupProps = Partial<
  Omit<React.ComponentProps<typeof CreateWorkspaceModal>, "open" | "onOpenChange" | "onCreate">
>;

function setup(props: SetupProps = {}) {
  const onCreate = vi
    .fn<(input: CreateWorkspaceInput) => Promise<Workspace>>()
    .mockResolvedValue(CREATED);
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = render(
    <CreateWorkspaceModal
      open
      onOpenChange={onOpenChange}
      onCreate={onCreate}
      {...props}
    />,
  );
  return { ...view, onCreate, onOpenChange };
}

function dialog() {
  return screen.getByRole("dialog");
}

/** dataTransfer duplo — `DataTransfer` não é construível no jsdom. */
function dataTransfer(files: File[]) {
  return { files, items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })) };
}

beforeEach(() => {
  h.isMobile = false;
  h.isMJV = false;
  h.isMjvAdmin = false;
  h.currentTenantId = null;
  h.navigate = vi.fn();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

/* ── 1. Modo criar × modo editar ─────────────────────────────────────── */

describe("passo 1 — modo criar", () => {
  it("mostra o título de criação e uma única ação", () => {
    setup();
    expect(screen.getByText("Criar espaço", { selector: "h2, [data-slot='dialog-title']" }))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar espaço" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Próximo/ })).not.toBeInTheDocument();
    expect(screen.getByText("Crie um espaço de trabalho")).toBeInTheDocument();
  });

  it("nome vazio vira 'Sem título' e ícone/cor saem do sorteio", async () => {
    // O sorteio de ícone/cor passou a vir de `randomUnitFloat()` (CSPRNG), então
    // fixar `Math.random` não controlaria mais nada — zerar o buffer do
    // `getRandomValues` é o equivalente, e exercita a cadeia real.
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation((array) => {
      new Uint8Array(
        (array as ArrayBufferView).buffer as ArrayBuffer,
      ).fill(0);
      return array;
    });
    const { onCreate, onOpenChange } = setup();

    await userEvent.click(screen.getByRole("button", { name: "Criar espaço" }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: "Sem título",
      kind: "standard",
      custom_instructions: undefined,
      icon: WORKSPACE_ICON_NAMES[0],
      color: "#6366f1",
      artifact_ids: [],
    });
    // Sucesso: fecha o modal, avisa e navega já com o painel de KB aberto.
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(toast.success).toHaveBeenCalledWith(COPY.success.created('Espaço "Espaço novo"'));
    expect(h.navigate).toHaveBeenCalledWith("/workspaces/ws-novo", {
      state: { openKnowledgePanel: true },
    });
  });

  it("respeita initialName e o nome digitado", async () => {
    const { onCreate } = setup({ initialName: "Vindo da home" });
    const input = screen.getByLabelText("Nome do espaço");
    expect(input).toHaveValue("Vindo da home");

    await userEvent.clear(input);
    await userEvent.type(input, "Pesquisa Q3");
    await userEvent.click(screen.getByRole("button", { name: "Criar espaço" }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toMatchObject({ name: "Pesquisa Q3" });
  });
});

describe("modo editar", () => {
  it("pré-preenche os campos e abre o Contexto quando há instruções salvas", () => {
    setup({ workspace: EXISTING, artifacts: ARTIFACTS, onUpdate: vi.fn() });

    expect(screen.getByText("Configurações do espaço")).toBeInTheDocument();
    expect(screen.getByText("Edite o espaço")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome do espaço")).toHaveValue("Espaço salvo");
    expect(screen.getByPlaceholderText(/Oriente como a Flint deve atuar/)).toHaveValue(
      "Instruções salvas",
    );
    expect(screen.getByRole("button", { name: /Próximo/ })).toBeInTheDocument();
  });

  it("Próximo leva ao passo 2, Voltar retorna ao passo 1", async () => {
    setup({ workspace: EXISTING, artifacts: ARTIFACTS, onUpdate: vi.fn() });

    await userEvent.click(screen.getByRole("button", { name: /Próximo/ }));
    expect(screen.getByText("Fontes do espaço")).toBeInTheDocument();
    // Pluraliza a partir dos artefatos já vinculados (2).
    expect(screen.getByText("2 artefatos selecionados.")).toBeInTheDocument();
    expect(screen.getByText("Persona A")).toBeInTheDocument();
    expect(screen.getByText("Entrevista B")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(screen.getByText("Configurações do espaço")).toBeInTheDocument();
  });

  it("Salvar chama onUpdate com o formulário e avisa sucesso", async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const { onOpenChange } = setup({ workspace: EXISTING, artifacts: ARTIFACTS, onUpdate });

    await userEvent.click(screen.getByRole("button", { name: /Próximo/ }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(onUpdate).toHaveBeenCalledTimes(1));
    expect(onUpdate).toHaveBeenCalledWith({
      name: "Espaço salvo",
      custom_instructions: "Instruções salvas",
      icon: "Rocket",
      color: "#22c55e",
      artifact_ids: ["a1", "a2"],
    });
    expect(toast.success).toHaveBeenCalledWith(COPY.success.updated("Espaço"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("falha no onUpdate mostra o erro e mantém o modal aberto", async () => {
    const onUpdate = vi.fn().mockRejectedValue(new Error("boom"));
    const { onOpenChange } = setup({ workspace: EXISTING, onUpdate });

    await userEvent.click(screen.getByRole("button", { name: /Próximo/ }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.errors.save));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByText("Fontes do espaço")).toBeInTheDocument();
  });

  it("sem onUpdate o botão Salvar não faz nada", async () => {
    setup({ workspace: EXISTING });
    await userEvent.click(screen.getByRole("button", { name: /Próximo/ }));
    await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

/* ── 2 e 3. Picker de tipo e o que cada kind mostra ──────────────────── */

describe("seletor de tipo de espaço", () => {
  it("usuário comum não vê o seletor e cria sempre standard", () => {
    setup();
    expect(screen.queryByText("Tipo de espaço")).not.toBeInTheDocument();
    // standard mantém "(opcional)" inline e a seção de ícone/cor.
    expect(screen.getByText("(opcional)")).toBeInTheDocument();
    expect(screen.getByText("Ícone e cor")).toBeInTheDocument();
  });

  it("mjv-member fora de um cliente também não vê o seletor", () => {
    h.isMJV = true;
    setup();
    expect(screen.queryByText("Tipo de espaço")).not.toBeInTheDocument();
  });

  it("mjv-admin sem cliente vê o seletor e o default é Espaço Padrão", () => {
    h.isMjvAdmin = true;
    setup();
    expect(screen.getByText("Tipo de espaço")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Espaço Padrão/ })).toHaveClass("border-primary");
    expect(screen.getByText("Ícone e cor")).toBeInTheDocument();
  });

  it("mjv-member dentro de um cliente vê o seletor e o default é Entrega de projetos", () => {
    h.isMJV = true;
    h.currentTenantId = "tenant-1";
    setup();
    expect(screen.getByRole("button", { name: /Entrega de projetos/ })).toHaveClass(
      "border-primary",
    );
    // Variante MJV: sem "(opcional)" inline, sem seção de ícone/cor.
    expect(screen.queryByText("(opcional)")).not.toBeInTheDocument();
    expect(screen.queryByText("Ícone e cor")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Sobre o campo Contexto")).toBeInTheDocument();
  });

  it("trocar para Flint Insight troca o kind enviado e esconde ícone/cor", async () => {
    h.isMjvAdmin = true;
    const { onCreate } = setup();

    await userEvent.click(screen.getByRole("button", { name: /Flint Insight/ }));
    expect(screen.queryByText("Ícone e cor")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Sobre o campo Contexto")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Criar espaço" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toMatchObject({ kind: "mjv-trend" });
  });

  it("voltar para Espaço Padrão restaura o '(opcional)' e a seção de ícone", async () => {
    h.isMjvAdmin = true;
    h.currentTenantId = "tenant-1";
    setup();
    expect(screen.queryByText("(opcional)")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Espaço Padrão/ }));
    expect(screen.getByText("(opcional)")).toBeInTheDocument();
    expect(screen.getByText("Ícone e cor")).toBeInTheDocument();
    expect(screen.queryByLabelText("Sobre o campo Contexto")).not.toBeInTheDocument();
  });
});

/* ── 4. Seções colapsáveis ───────────────────────────────────────────── */

describe("seções colapsáveis", () => {
  it("Contexto abre, aceita texto e vai junto no onCreate", async () => {
    const { onCreate } = setup();
    expect(screen.queryByPlaceholderText(/Oriente como a Flint/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Contexto/ }));
    const textarea = screen.getByPlaceholderText(/Oriente como a Flint/);
    await userEvent.type(textarea, "Seja objetiva");

    await userEvent.click(screen.getByRole("button", { name: "Criar espaço" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toMatchObject({ custom_instructions: "Seja objetiva" });
  });

  it("Contexto fecha de novo no segundo clique", async () => {
    setup();
    const toggle = screen.getByRole("button", { name: /Contexto/ });
    await userEvent.click(toggle);
    expect(screen.getByPlaceholderText(/Oriente como a Flint/)).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.queryByPlaceholderText(/Oriente como a Flint/)).not.toBeInTheDocument();
  });

  it("com o picker de ícone aberto, a escolha do usuário vence o sorteio", async () => {
    // O sorteio de ícone/cor passou a vir de `randomUnitFloat()` (CSPRNG), então
    // fixar `Math.random` não controlaria mais nada — zerar o buffer do
    // `getRandomValues` é o equivalente, e exercita a cadeia real.
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation((array) => {
      new Uint8Array(
        (array as ArrayBufferView).buffer as ArrayBuffer,
      ).fill(0);
      return array;
    });
    const { onCreate } = setup();

    await userEvent.click(screen.getByRole("button", { name: "Ícone e cor" }));
    const alvo = WORKSPACE_ICON_NAMES[3];
    await userEvent.click(screen.getByRole("button", { name: alvo }));
    // Última cor da paleta, pra não colidir com o default.
    const cores = within(dialog()).getAllByRole("button", { name: "" });
    await userEvent.click(cores[cores.length - 1]);

    await userEvent.click(screen.getByRole("button", { name: "Criar espaço" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate.mock.calls[0][0]).toMatchObject({ icon: alvo, color: "#78716c" });
  });

  it("picker de ícone fecha no segundo clique", async () => {
    setup();
    const toggle = screen.getByRole("button", { name: "Ícone e cor" });
    await userEvent.click(toggle);
    expect(screen.getByRole("button", { name: WORKSPACE_ICON_NAMES[0] })).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(
      screen.queryByRole("button", { name: WORKSPACE_ICON_NAMES[0] }),
    ).not.toBeInTheDocument();
  });
});

/* ── 5. Arquivos: drag & drop, input e remoção ───────────────────────── */

describe("fontes por arquivo", () => {
  const arquivo = () => new File(["conteudo"], "relatorio.pdf", { type: "application/pdf" });

  it("arrastar mostra o overlay e soltar leva ao passo 2 com a fonte listada", () => {
    setup();
    const alvo = dialog();

    fireEvent.dragEnter(alvo, { dataTransfer: dataTransfer([arquivo()]) });
    expect(screen.getByText("Solte arquivos aqui")).toBeInTheDocument();
    expect(alvo).toHaveClass("ring-2");

    fireEvent.dragOver(alvo, { dataTransfer: dataTransfer([arquivo()]) });
    fireEvent.drop(alvo, { dataTransfer: dataTransfer([arquivo()]) });

    // O overlay sai por animação de exit (AnimatePresence); o estado de
    // arraste em si é observável na hora pela classe do container.
    expect(alvo).not.toHaveClass("ring-2");
    expect(screen.getByText("Fontes do espaço")).toBeInTheDocument();
    expect(screen.getByText("relatorio.pdf")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      "Fontes adicionadas",
      expect.objectContaining({ description: "1 arquivo adicionado." }),
    );
  });

  it("sair do arraste desliga o estado de arraste", () => {
    setup();
    const alvo = dialog();
    fireEvent.dragEnter(alvo, { dataTransfer: dataTransfer([arquivo()]) });
    expect(alvo).toHaveClass("ring-2");
    fireEvent.dragLeave(alvo, { dataTransfer: dataTransfer([arquivo()]) });
    expect(alvo).not.toHaveClass("ring-2");
  });

  it("soltar sem arquivo nenhum não muda de passo", () => {
    setup();
    fireEvent.drop(dialog(), { dataTransfer: dataTransfer([]) });
    expect(screen.getByText("Criar espaço", { selector: "h2, [data-slot='dialog-title']" }))
      .toBeInTheDocument();
  });

  it("em mobile o arraste é ignorado (sem handlers)", () => {
    h.isMobile = true;
    setup();
    fireEvent.dragEnter(dialog(), { dataTransfer: dataTransfer([arquivo()]) });
    expect(screen.queryByText("Solte arquivos aqui")).not.toBeInTheDocument();
  });

  it("input de arquivo aceita múltiplos e o X remove a fonte", async () => {
    setup({ workspace: EXISTING, onUpdate: vi.fn() });
    await userEvent.click(screen.getByRole("button", { name: /Próximo/ }));

    const input = screen.getByLabelText("Adicionar fontes ao espaço");
    fireEvent.change(input, {
      target: {
        files: [
          new File(["a"], "planilha.xlsx"),
          new File(["b"], "foto.png"),
        ],
      },
    });

    expect(screen.getByText("planilha.xlsx")).toBeInTheDocument();
    expect(screen.getByText("foto.png")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith(
      "Fontes adicionadas",
      expect.objectContaining({ description: "2 arquivos adicionados." }),
    );

    const linha = screen.getByText("planilha.xlsx").closest("div[class*='group']") as HTMLElement;
    await userEvent.click(
      within(linha).getByRole("button", { name: "Remover da base de conhecimento" }),
    );

    await waitFor(
      () => expect(screen.queryByText("planilha.xlsx")).not.toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(screen.getByText("foto.png")).toBeInTheDocument();
  });
});
