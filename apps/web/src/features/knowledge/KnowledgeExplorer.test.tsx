import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfirmProvider } from "@/hooks/use-confirm";
import { KnowledgeExplorer } from "./KnowledgeExplorer";

/** ConfirmProvider embrulha porque o Apagar do menu de pasta usa useConfirm.
    `canUpload` default `true` só aqui, no helper de teste: o componente exige a
    prop justamente para que nenhuma TELA a esqueça e caia em fail-open. */
function renderExplorer(query = "", canUpload = true) {
  return render(
    <ConfirmProvider>
      <KnowledgeExplorer query={query} canUpload={canUpload} />
    </ConfirmProvider>,
  );
}

/** Contêiner do grid — é ele que recebe os handlers de arrastar-e-soltar (o
    irmão da árvore). Sem papel nem label próprios: a dropzone é uma área, não
    um controle. */
function dropZone(): HTMLElement {
  return screen.getByLabelText("Pastas da biblioteca").nextElementSibling as HTMLElement;
}

/** DataTransfer mínimo que o `useFileDropZone` consome: `items` acende o overlay
    no dragEnter, `files` é o que o drop entrega. */
function dragWith(files: File[]) {
  return {
    dataTransfer: {
      files,
      items: files.map((f) => ({ kind: "file", type: f.type })),
      types: ["Files"],
    },
  };
}

/** Botão ⋮ (ArtifactRow "Mais opções") da linha de uma pasta OU doc na árvore. */
function treeRowMoreButton(rowLabel: string): HTMLElement {
  const tree = within(screen.getByLabelText("Pastas da biblioteca"));
  const row = tree.getByText(rowLabel).closest("div")!;
  return within(row as HTMLElement).getByRole("button", { name: "Mais opções" });
}

describe("KnowledgeExplorer — árvore, busca e grid", () => {
  it("mostra o seed inteiro no grid", () => {
    renderExplorer();
    expect(screen.getAllByRole("article")).toHaveLength(10);
  });

  it("a busca (query do header do LibraryView) filtra o grid E a árvore", () => {
    renderExplorer("drex");
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByText(/Guia interno Drex/)).toBeInTheDocument();
    // Árvore acompanha: só a pasta com match fica (aberta, com o doc à vista).
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    expect(tree.getByText("Guia interno Drex.md")).toBeInTheDocument();
    expect(tree.queryByText("Mercado")).not.toBeInTheDocument();
  });

  it("upload adiciona card no grid (conteúdo de md é lido na hora)", async () => {
    const user = userEvent.setup();
    renderExplorer();
    const input = screen.getByLabelText("Enviar arquivo") as HTMLInputElement;
    await user.upload(input, new File(["x"], "nova-norma.md"));
    // addFiles é async (file.text()): espera o card entrar.
    expect(await screen.findByText("nova-norma.md")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(11);
  });

  it("árvore de pastas: accordion abre os docs e clicar num doc abre o painel à direita", async () => {
    const user = userEvent.setup();
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    expect(tree.getByText("Processos")).toBeInTheDocument();
    // Fechada, os docs não aparecem; abrir o accordion revela.
    expect(tree.queryByText("Playbook de onboarding.md")).not.toBeInTheDocument();
    await user.click(tree.getByText("Processos"));
    await user.click(await tree.findByText("Playbook de onboarding.md"));
    // Painel inline (não modal): o Fechar do detalhe aparece e o grid sai de cena.
    expect(await screen.findByRole("button", { name: "Fechar" })).toBeInTheDocument();
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("menu ⋮ da pasta: Editar renomeia a pasta na árvore", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await user.click(treeRowMoreButton("Processos"));
    await user.click(await screen.findByRole("menuitem", { name: "Editar" }));
    const input = await screen.findByLabelText("Nome da pasta");
    await user.clear(input);
    await user.type(input, "Operações internas");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    expect(tree.getByText("Operações internas")).toBeInTheDocument();
    expect(tree.queryByText("Processos")).not.toBeInTheDocument();
  });

  it("menu ⋮ da pasta: Apagar (com confirmação) remove a pasta e seus docs", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await user.click(treeRowMoreButton("Processos"));
    await user.click(await screen.findByRole("menuitem", { name: "Apagar" }));
    // Dialog de confirmação destrutiva (useConfirm).
    await user.click(await screen.findByRole("button", { name: "Apagar" }));
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    expect(tree.queryByText("Processos")).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(8);
  });

  it("menu ⋮ do doc: Editar renomeia só o nome", async () => {
    const user = userEvent.setup();
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    await user.click(tree.getByText("Processos"));
    await tree.findByText("Playbook de onboarding.md");
    await user.click(treeRowMoreButton("Playbook de onboarding.md"));
    await user.click(await screen.findByRole("menuitem", { name: "Editar" }));
    const input = await screen.findByLabelText("Nome do documento");
    await user.clear(input);
    await user.type(input, "Playbook v2.md");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(tree.getByText("Playbook v2.md")).toBeInTheDocument();
    // Nome atualizado também no card do grid (árvore + card = 2 ocorrências).
    expect(screen.getAllByText(/Playbook v2\.md/).length).toBeGreaterThanOrEqual(2);
  });

  it("menu ⋮ do doc: Mover troca o doc de pasta", async () => {
    const user = userEvent.setup();
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    await user.click(tree.getByText("Processos"));
    await tree.findByText("Playbook de onboarding.md");
    await user.click(treeRowMoreButton("Playbook de onboarding.md"));
    await user.click(await screen.findByRole("menuitem", { name: "Mover" }));
    await user.click(await screen.findByLabelText("Pasta de destino"));
    await user.click(await screen.findByRole("option", { name: "Pesquisas" }));
    await user.click(screen.getByRole("button", { name: "Mover" }));
    // Saiu de Processos; aparece sob Pesquisas.
    expect(tree.queryByText("Playbook de onboarding.md")).not.toBeInTheDocument();
    await user.click(tree.getByText("Pesquisas"));
    expect(await tree.findByText("Playbook de onboarding.md")).toBeInTheDocument();
  });

  it("menu ⋮ do doc: Apagar (com confirmação) remove o doc", async () => {
    const user = userEvent.setup();
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    await user.click(tree.getByText("Processos"));
    await tree.findByText("Playbook de onboarding.md");
    await user.click(treeRowMoreButton("Playbook de onboarding.md"));
    await user.click(await screen.findByRole("menuitem", { name: "Apagar" }));
    await user.click(await screen.findByRole("button", { name: "Apagar" }));
    expect(tree.queryByText("Playbook de onboarding.md")).not.toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(9);
  });

  it("renomear pelo título inline persiste na hora; Fechar volta pro grid atualizado", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await user.click(screen.getByRole("button", { name: /Guia interno Drex/ }));
    await user.click(await screen.findByRole("button", { name: "Guia interno Drex.md" }));
    const name = await screen.findByLabelText("Nome");
    await user.clear(name);
    await user.type(name, "Guia Drex v2.md{Enter}");
    // O Enter já persistiu (padrão do canvas) e o painel continua aberto.
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.getByText("Guia Drex v2.md")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(10);
  });

  it('"Nova pasta" (botão da árvore) cria a pasta na raiz', async () => {
    const user = userEvent.setup();
    renderExplorer();
    await user.click(screen.getByRole("button", { name: "Nova pasta" }));
    await user.type(await screen.findByLabelText("Nome da pasta"), "Jurídico");
    await user.click(screen.getByRole("button", { name: "Criar" }));
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    expect(tree.getByText("Jurídico")).toBeInTheDocument();
  });

  it("⋮ da pasta: Nova subpasta aninha e Mover leva pra dentro de outra pasta", async () => {
    const user = userEvent.setup();
    renderExplorer();
    // Nova subpasta dentro de Processos.
    await user.click(treeRowMoreButton("Processos"));
    await user.click(await screen.findByRole("menuitem", { name: "Nova subpasta" }));
    await user.type(await screen.findByLabelText("Nome da pasta"), "Rotinas");
    await user.click(screen.getByRole("button", { name: "Criar" }));
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    // A subpasta aparece com o caminho aberto (criar já expande a mãe).
    expect(await tree.findByText("Rotinas")).toBeInTheDocument();
    // Mover Pesquisas pra dentro de Processos.
    await user.click(treeRowMoreButton("Pesquisas"));
    await user.click(await screen.findByRole("menuitem", { name: "Mover" }));
    await user.click(await screen.findByLabelText("Mover para"));
    await user.click(await screen.findByRole("option", { name: "Processos" }));
    await user.click(screen.getByRole("button", { name: "Mover" }));
    // Pesquisas segue visível — agora como filha (Processos está aberta).
    expect(await tree.findByText("Pesquisas")).toBeInTheDocument();
  });

  it("clique direito numa pasta abre o menu de contexto com as ações", async () => {
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    fireEvent.contextMenu(tree.getByText("Processos"));
    expect(await screen.findByRole("menuitem", { name: "Nova subpasta" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Apagar" })).toBeInTheDocument();
  });

  it("modo edição: lápis liga checkboxes, marcar pasta seleciona os docs e a lixeira apaga em lote", async () => {
    const user = userEvent.setup();
    renderExplorer();
    // Sem modo edição não há checkbox nenhum na árvore.
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Editar seleção" }));
    // Checkbox da pasta marca todos os docs dela (folhas da subárvore).
    await user.click(screen.getByRole("checkbox", { name: "Selecionar Processos" }));
    expect(screen.getByText("2 selecionados")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Apagar selecionados" }));
    await user.click(await screen.findByRole("button", { name: "Apagar" }));
    expect(screen.getAllByRole("article")).toHaveLength(8);
    // X sai do modo edição e os checkboxes somem.
    await user.click(screen.getByRole("button", { name: "Sair da seleção" }));
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("ordenar por nome (menu da árvore) reordena o grid", async () => {
    const user = userEvent.setup();
    renderExplorer();
    await user.click(screen.getByRole("button", { name: "Ordenar" }));
    await user.click(await screen.findByRole("menuitem", { name: "Nome" }));
    const names = screen
      .getAllByRole("article")
      .map((card) => card.getAttribute("aria-label"));
    expect(names).toEqual([...names].sort((a, b) => a!.localeCompare(b!, "pt-BR")));
  });

  it("pasta mostra a contagem de docs da subárvore no slot do ⋮", () => {
    renderExplorer();
    const tree = within(screen.getByLabelText("Pastas da biblioteca"));
    const row = tree.getByText("Processos").closest("div")!;
    // A contagem vive DENTRO do botão "Mais opções" (repouso; hover vira ⋮).
    const more = within(row as HTMLElement).getByRole("button", { name: "Mais opções" });
    expect(within(more).getByText("2")).toBeInTheDocument();
  });
});

/* ── Envio de arquivo: as três portas ────────────────────────────────────────
   Botão do header (via `uploadTriggerRef` → o input daqui), item "Enviar
   arquivo" do menu de contexto e arrastar-e-soltar. Quem libera é a tela
   (`canUpload`); aqui se prova que a prop fecha as TRÊS — fechar só a primeira
   seria cosmético. */
describe("KnowledgeExplorer — envio de arquivo governado por canUpload", () => {
  it("liberado: o menu de contexto do fundo oferece 'Enviar arquivo'", async () => {
    renderExplorer();
    fireEvent.contextMenu(screen.getByLabelText("Pastas da biblioteca"));
    expect(await screen.findByRole("menuitem", { name: "Nova pasta" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Enviar arquivo" })).toBeInTheDocument();
  });

  it("bloqueado: some o item do menu de contexto, e 'Nova pasta' fica", async () => {
    renderExplorer("", false);
    fireEvent.contextMenu(screen.getByLabelText("Pastas da biblioteca"));
    // Criar pasta não é envio — segue disponível (fora do escopo do gate).
    expect(await screen.findByRole("menuitem", { name: "Nova pasta" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Enviar arquivo" })).not.toBeInTheDocument();
  });

  it("bloqueado: não há input de arquivo para o botão do header acionar", () => {
    renderExplorer("", false);
    expect(screen.queryByLabelText("Enviar arquivo")).not.toBeInTheDocument();
  });

  it("liberado: arrastar acende o overlay e soltar adiciona o documento", async () => {
    renderExplorer();
    const zona = dropZone();
    fireEvent.dragEnter(zona, dragWith([new File(["x"], "arrastada.md")]));
    expect(screen.getByText("Solte os arquivos aqui")).toBeInTheDocument();

    fireEvent.drop(zona, dragWith([new File(["x"], "arrastada.md")]));
    expect(await screen.findByText("arrastada.md")).toBeInTheDocument();
    expect(screen.getAllByRole("article")).toHaveLength(11);
  });

  it("bloqueado: arrastar não acende overlay e soltar não adiciona nada", async () => {
    renderExplorer("", false);
    const zona = dropZone();
    fireEvent.dragEnter(zona, dragWith([new File(["x"], "arrastada.md")]));
    // Sem handlers ligados ao contêiner, `isDragging` nunca vira true: nada de
    // convidar para uma ação que seria descartada.
    expect(screen.queryByText("Solte os arquivos aqui")).not.toBeInTheDocument();

    fireEvent.drop(zona, dragWith([new File(["x"], "arrastada.md")]));
    // `findBy` do caso positivo prova que o card levaria um tick para entrar;
    // aqui a espera é a mesma, e o acervo continua o do seed.
    await expect(screen.findByText("arrastada.md")).rejects.toThrow();
    expect(screen.getAllByRole("article")).toHaveLength(10);
  });
});
