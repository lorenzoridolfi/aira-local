import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SquadFilesView, type GuardarAnexo } from "./SquadFilesView";
import type { SquadPhase, SquadPhaseVersion } from "../lib/squad-engine";
import type { EstadoDoAnexo } from "../lib/anexos-da-sessao";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";

// Sem layout no jsdom o grupo mede zero, e os ouvintes de ponteiro do
// `react-resizable-panels` lançam. O recolher vem dos botões, que o teste cobre.
vi.mock("@aira/ui/components/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));

const phases: SquadPhase[] = [
  {
    phase_id: "p1",
    name: "Explorar o desafio",
    primitive: "diverge",
    text: "# conteúdo da fase",
    contributors: ["Orquestrador"],
  },
  { phase_id: "p2", name: "Síntese", primitive: "synthesis", text: "# readout", contributors: [] },
];

describe("SquadFilesView — árvore por fase (ArtifactTree)", () => {
  it("renderiza a árvore já expandida: o entregável no topo e a fase visível, sem raiz com o nome", () => {
    render(<SquadFilesView phases={phases} running={false} error={null} title="Minha sessão" />);
    // O nome da sessão não é um nó: ele está no header e dá nome ao zip.
    expect(screen.queryByText("Minha sessão")).not.toBeInTheDocument();
    expect(screen.getByText("2 arquivos")).toBeInTheDocument();
    expect(screen.getByText("Fases do processo")).toBeInTheDocument();
    // a folha da fase aparece sem clique (a árvore inicia aberta)
    expect(screen.getByText(/Explorar o desafio/)).toBeInTheDocument();
    // "Readout" não existe na tela: é "Entregável final" (ux-writing, 09/09).
    expect(screen.queryByText(/Readout/)).not.toBeInTheDocument();
  });

  it("concluída, abre o entregável na barra do arquivo, formatado, com Visualizar · Código, sem baixar próprio", () => {
    render(<SquadFilesView phases={phases} running={false} error={null} />);
    expect(screen.getByRole("heading", { name: "Entregável final.md" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Visualizar" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Código" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Baixar arquivo" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Baixar tudo (.zip)" })).toBeInTheDocument();
  });

  it("clicar numa fase abre o markdown dela, com os contribuidores", async () => {
    const user = userEvent.setup();
    render(<SquadFilesView phases={phases} running={false} error={null} />);
    await user.click(screen.getByText(/Explorar o desafio/));
    expect(screen.getByRole("heading", { name: "01 · Explorar o desafio.md" })).toBeInTheDocument();
    expect(screen.getByText("Orquestrador")).toBeInTheDocument();
  });

  it("mostra a linha viva 'Próxima fase…' enquanto roda", () => {
    render(<SquadFilesView phases={phases} running error={null} />);
    expect(screen.getByText("Próxima fase…")).toBeInTheDocument();
  });
});

describe("SquadFilesView — o andamento antes do primeiro arquivo", () => {
  it("sem roteiro, diz que está montando", () => {
    render(<SquadFilesView phases={[]} running error={null} />);
    expect(screen.getAllByText("Montando o roteiro da sessão").length).toBeGreaterThan(0);
  });

  it("com a fase rodando, mostra o contador, o nome e o que ela faz", () => {
    render(
      <SquadFilesView
        phases={[]}
        running
        error={null}
        plan={{ session_id: "s1", total: 5, phases: [] }}
        progress={{
          phase_id: "p1",
          name: "Enquadramento",
          index: 1,
          total: 5,
          status: "running",
          activity: "generating",
          elapsed_s: 42,
        }}
      />,
    );
    expect(screen.getAllByText("Fase 1 de 5 · Enquadramento").length).toBeGreaterThan(0);
    expect(screen.getByText("Escrevendo · 0:42")).toBeInTheDocument();
  });
});

describe("SquadFilesView — na fila, sem arquivo", () => {
  it("antes de começar, diz que a sessão começa sozinha", () => {
    render(<SquadFilesView phases={[]} running error={null} momento="na-fila" />);
    expect(screen.getByText("Na fila")).toBeInTheDocument();
    expect(screen.getByText("Começa sozinha quando chegar a vez")).toBeInTheDocument();
  });

  it("na fila para retomar, diz que a sessão continua de onde parou", () => {
    render(<SquadFilesView phases={[]} running error={null} momento="na-fila-para-retomar" />);
    expect(screen.getByText("Na fila")).toBeInTheDocument();
    expect(screen.getByText("Continua de onde parou quando chegar a vez")).toBeInTheDocument();
    expect(screen.queryByText("Começa sozinha quando chegar a vez")).not.toBeInTheDocument();
  });
});

describe("SquadFilesView — a coluna recolhe pela barra do arquivo", () => {
  it("Recolher arquivos tira a coluna do foco e Mostrar arquivos a traz de volta", async () => {
    const user = userEvent.setup();
    const { container } = render(<SquadFilesView phases={phases} running={false} error={null} />);
    const coluna = () => container.querySelector("aside")!;
    expect(coluna()).not.toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "Recolher arquivos" }));
    expect(coluna()).toHaveAttribute("inert");
    // O arquivo aberto continua onde estava.
    expect(screen.getByRole("heading", { name: "Entregável final.md" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mostrar arquivos" }));
    expect(coluna()).not.toHaveAttribute("inert");
  });
});

describe("SquadFilesView — a pasta Anexos", () => {
  const attachments: AttachmentRef[] = [{ kind: "file", id: "a1", name: "contexto.pdf", size: 10 }];

  /* Spec 2026-10-20-anexos §5.1: cada anexo diz se chega aos agentes, e o que chega pode
     ir para os documentos do cliente. */
  const md: AttachmentRef = { kind: "file", id: "a-md", name: "briefing.md", size: 10 };
  const pdf: AttachmentRef = { kind: "file", id: "a-pdf", name: "contexto.pdf", size: 10 };
  const comEstados =
    (mapa: Record<string, EstadoDoAnexo>) =>
    (a: AttachmentRef): EstadoDoAnexo =>
      mapa[a.id] ?? "chega";
  const guardar = (extra: Partial<GuardarAnexo> = {}) => ({
    rotulo: "Guardar nos documentos de Autocompara",
    pode: () => true,
    guardados: new Set<string>(),
    onGuardar: vi.fn(),
    ...extra,
  });

  it("anexo que não chega fica apagado e a lista diz por quê", () => {
    render(
      <SquadFilesView
        phases={phases}
        running={false}
        error={null}
        attachments={[md, pdf]}
        estadoDoAnexo={comEstados({ "a-pdf": "fora" })}
        guardarAnexo={guardar()}
      />,
    );
    expect(screen.getByText("Não chega")).toBeInTheDocument();
    expect(screen.getByText("Por enquanto, só .md e .txt chegam aos agentes.")).toBeInTheDocument();
    // Só o .md tem o ⋮: o PDF não tem o que guardar.
    expect(screen.getAllByLabelText("Mais opções")).toHaveLength(1);
  });

  it("anexo recusado: a lista conta os que não chegaram", () => {
    render(
      <SquadFilesView
        phases={phases}
        running={false}
        error={null}
        attachments={[md]}
        estadoDoAnexo={comEstados({ "a-md": "recusado" })}
        guardarAnexo={guardar()}
      />,
    );
    expect(screen.getByText("Não chegou")).toBeInTheDocument();
    expect(screen.getByText("1 anexo não chegou aos agentes desta sessão.")).toBeInTheDocument();
  });

  /* Contra o motor de hoje todo .md é recusado na sessão, e guardar nos documentos do
     cliente é justamente o caminho que já funciona (spec §4): o recusado também oferece. */
  it("anexo recusado ainda pode ir para os documentos do cliente", async () => {
    const user = userEvent.setup();
    const opcoes = guardar();
    render(
      <SquadFilesView
        phases={phases}
        running={false}
        error={null}
        attachments={[md]}
        estadoDoAnexo={comEstados({ "a-md": "recusado" })}
        guardarAnexo={opcoes}
      />,
    );
    await user.click(screen.getByLabelText("Mais opções"));
    await user.click(await screen.findByRole("menuitem", { name: "Guardar nos documentos de Autocompara" }));
    expect(opcoes.onGuardar).toHaveBeenCalledWith(md);
  });

  it("o ⋮ do anexo que chega oferece guardar nos documentos do cliente", async () => {
    const user = userEvent.setup();
    const opcoes = guardar();
    render(<SquadFilesView phases={phases} running={false} error={null} attachments={[md]} guardarAnexo={opcoes} />);
    await user.click(screen.getByLabelText("Mais opções"));
    await user.click(await screen.findByRole("menuitem", { name: "Guardar nos documentos de Autocompara" }));
    expect(opcoes.onGuardar).toHaveBeenCalledWith(md);
  });

  it("anexo guardado mostra Nos documentos e perde o ⋮", () => {
    render(
      <SquadFilesView
        phases={phases}
        running={false}
        error={null}
        attachments={[md]}
        guardarAnexo={guardar({ guardados: new Set(["a-md"]) })}
      />,
    );
    expect(screen.getByText("Nos documentos")).toBeInTheDocument();
    expect(screen.queryByLabelText("Mais opções")).not.toBeInTheDocument();
  });

  it("a lista de anexos não tem Apagar: o anexo é da sessão", async () => {
    const user = userEvent.setup();
    render(<SquadFilesView phases={phases} running={false} error={null} attachments={[md]} guardarAnexo={guardar()} />);
    await user.click(screen.getByLabelText("Mais opções"));
    await screen.findByRole("menuitem", { name: "Guardar nos documentos de Autocompara" });
    expect(screen.queryByRole("menuitem", { name: "Apagar" })).not.toBeInTheDocument();
  });

  it("sem quem possa guardar, o anexo que chega fica sem ⋮", () => {
    render(<SquadFilesView phases={phases} running={false} error={null} attachments={[md]} />);
    expect(screen.getByText("briefing.md")).toBeInTheDocument();
    expect(screen.queryByLabelText("Mais opções")).not.toBeInTheDocument();
  });

  it("sem anexo não há a pasta Anexos", () => {
    render(<SquadFilesView phases={phases} running={false} error={null} />);
    expect(screen.queryByText("Anexos")).not.toBeInTheDocument();
  });

  it("mostra a coluna com a pasta Anexos mesmo sem arquivos de sessão", () => {
    render(<SquadFilesView phases={[]} running={false} error={null} attachments={attachments} />);
    expect(screen.getByText("Anexos")).toBeInTheDocument();
    expect(screen.getByText("contexto.pdf")).toBeInTheDocument();
    expect(screen.getByText("Nenhum arquivo")).toBeInTheDocument();
    // O painel do arquivo diz que não há nada aberto, sem cair no estado de sessão vazia.
    expect(screen.getByText("Nenhum arquivo nesta sessão.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recolher arquivos" })).toBeInTheDocument();
  });
});

describe("SquadFilesView — versões da fase refeita (VER-06)", () => {
  const refeita: SquadPhase[] = [{ ...phases[0], text: "# versão nova", version: 2 }, phases[1]];
  const versoes: SquadPhaseVersion[] = [
    { version: 2, text: "# versão nova", atual: true, created_at: "2026-11-19T10:00:00Z", superseded_at: null },
    {
      version: 1,
      text: "# versão antiga",
      atual: false,
      created_at: "2026-11-19T09:00:00Z",
      superseded_at: "2026-11-19T10:00:00Z",
    },
  ];

  it("a árvore diz a versão e o seletor troca o documento pela versão anterior", async () => {
    const user = userEvent.setup();
    const ler = vi.fn().mockResolvedValue(versoes);
    render(<SquadFilesView phases={refeita} running={false} error={null} versoesDaFase={ler} />);

    await user.click(screen.getByText(/Explorar o desafio \(v2\)/));
    expect(screen.getByRole("heading", { name: "01 · Explorar o desafio (v2).md" })).toBeInTheDocument();
    const seletor = await screen.findByRole("combobox", { name: "Versão do documento" });
    expect(ler).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("option", { name: "v2 · atual" })).toBeInTheDocument();

    await user.selectOptions(seletor, "1");
    expect(screen.getByRole("heading", { name: "01 · Explorar o desafio (v1).md" })).toBeInTheDocument();
    expect(screen.getByText("Versão anterior")).toBeInTheDocument();
    expect(screen.getByText("versão antiga")).toBeInTheDocument();
  });

  it("fase nunca refeita não lê versões nem mostra seletor", async () => {
    const user = userEvent.setup();
    const ler = vi.fn().mockResolvedValue([]);
    render(<SquadFilesView phases={phases} running={false} error={null} versoesDaFase={ler} />);

    await user.click(screen.getByText(/Explorar o desafio/));
    expect(ler).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox", { name: "Versão do documento" })).not.toBeInTheDocument();
  });
});
